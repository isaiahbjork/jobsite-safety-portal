-- Writing records. Clients never insert or update submissions directly; they call these functions,
-- which run as the table owner after checking the caller. Every call is idempotent on its key, so the
-- device outbox can retry after a lost response without creating a duplicate.
--
-- Errors use PostgREST's PTxxx codes so the HTTP status is meaningful to the client:
--   PT401 not signed in · PT403 not allowed · PT404 not found · PT409 stale revision · PT422 incomplete

/* ---------- template helpers (the same rules as src/lib/forms/engine.ts) ---------- */

create or replace function public.form_condition_met(cond jsonb, vals jsonb) returns boolean
language plpgsql immutable as $$
declare v jsonb;
begin
  if cond is null or cond = 'null'::jsonb then return true; end if;
  v := vals -> (cond ->> 'field');
  if cond ? 'equals' then return coalesce(v = cond -> 'equals', false); end if;
  if cond ? 'in' then return coalesce(cond -> 'in' @> jsonb_build_array(v), false); end if;
  if cond ? 'truthy' then
    return v is not null and v not in ('null'::jsonb, 'false'::jsonb, '""'::jsonb, '[]'::jsonb, '0'::jsonb, '{}'::jsonb);
  end if;
  return true;
end $$;

create or replace function public.form_value_empty(field jsonb, v jsonb) returns boolean
language plpgsql immutable as $$
begin
  if v is null or v = 'null'::jsonb then return true; end if;
  case jsonb_typeof(v)
    when 'string' then return btrim(v #>> '{}') = '';
    when 'array'  then return jsonb_array_length(v) = 0;
    when 'object' then
      if field ->> 'type' = 'checklist' then
        return not exists (select 1 from jsonb_each(v) e where coalesce(e.value ->> 'r', '') <> '');
      end if;
      return v = '{}'::jsonb;
    else return false;
  end case;
end $$;

/** A field definition by id. */
create or replace function public.form_field(def jsonb, fid text) returns jsonb
language sql immutable as $$
  select f from jsonb_array_elements(coalesce(def -> 'sections', '[]')) sec, jsonb_array_elements(coalesce(sec -> 'fields', '[]')) f
  where f ->> 'id' = fid limit 1
$$;

/** A number on the form: an input value, or a computed field (sum or percent of others, worked out recursively). */
create or replace function public.form_number(def jsonb, vals jsonb, fid text) returns numeric
language plpgsql immutable as $$
declare
  f jsonb := public.form_field(def, fid);
  parts numeric[];
begin
  if f is null then return null; end if;
  if f ->> 'type' <> 'computed' then
    return case when jsonb_typeof(vals -> fid) = 'number' then (vals ->> fid)::numeric end;
  end if;
  parts := array(select public.form_number(def, vals, o.v) from jsonb_array_elements_text(f -> 'of') with ordinality o(v, i) order by o.i);
  if f ->> 'op' = 'sum' then
    if (select bool_and(p is null) from unnest(parts) p) then return null; end if;
    return (select sum(coalesce(p, 0)) from unnest(parts) p);
  end if;
  if parts[1] is null or parts[2] is null or parts[2] = 0 then return null; end if;
  return round(parts[1] / parts[2] * 1000) / 10;
end $$;

/** The message of the first computed field over its hard limit (a crane pick over chart capacity), or null. */
create or replace function public.form_blocked(def jsonb, vals jsonb) returns text
language sql immutable as $$
  select coalesce(f ->> 'blockLabel', 'Over the limit for ' || (f ->> 'label'))
  from jsonb_array_elements(coalesce(def -> 'sections', '[]')) sec, jsonb_array_elements(coalesce(sec -> 'fields', '[]')) f
  where f ->> 'type' = 'computed' and f ? 'blockAbove'
    and public.form_condition_met(f -> 'showIf', vals)
    and public.form_number(def, vals, f ->> 'id') > (f ->> 'blockAbove')::numeric
  limit 1
$$;

/** Whether a slot must be signed: "required", or "requiredWhenWarn" while that computed field is over its warning line. */
create or replace function public.form_slot_required(def jsonb, slot jsonb, vals jsonb) returns boolean
language plpgsql immutable as $$
declare
  f jsonb;
  v numeric;
begin
  if slot ? 'requiredWhenWarn' then
    f := public.form_field(def, slot ->> 'requiredWhenWarn');
    if f is null or not (f ? 'warnAbove') then return false; end if;
    v := public.form_number(def, vals, f ->> 'id');
    return v is not null and v > (f ->> 'warnAbove')::numeric;
  end if;
  return coalesce((slot ->> 'required')::boolean, false);
end $$;

/** Approval slots: the project's superintendent or PM ("supervisor") or its PM only ("pm") sign them, from their own sign-in. */
create or replace function public.form_is_approval(slot jsonb) returns boolean
language sql immutable as $$ select slot ->> 'who' in ('supervisor', 'pm') $$;

/** Required slots with no valid signature. With at_submit, approvals are left out: they go to the approver as a request. */
create or replace function public.form_unsigned(def jsonb, sigs jsonb, vals jsonb, at_submit boolean) returns text[]
language sql immutable as $$
  select coalesce(array_agg(slot ->> 'id'), '{}')
  from jsonb_array_elements(coalesce(def -> 'signatures', '[]')) slot
  where public.form_slot_required(def, slot, vals)
    and not (at_submit and public.form_is_approval(slot))
    and not exists (
      select 1 from jsonb_array_elements(coalesce(sigs, '[]')) s
      where s ->> 'slot' = slot ->> 'id' and coalesce((s ->> 'valid')::boolean, false)
    )
$$;

create or replace function public.form_slot_status(def jsonb, sigs jsonb, vals jsonb) returns text
language sql immutable as $$
  select case when cardinality(public.form_unsigned(def, sigs, vals, false)) > 0 then 'needs_signatures' else 'complete' end
$$;

/** Who may sign each kind of approval on a project: never the person who filed the form. */
create or replace function public.project_approvers(p text, filer text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'supervisor', coalesce((select jsonb_agg(distinct x) from unnest(array[pr.superintendent_id, pr.pm_id]) x where x is not null and x <> filer), '[]'),
    'pm',         coalesce((select jsonb_agg(x) from unnest(array[pr.pm_id]) x where x is not null and x <> filer), '[]')
  )
  from public.projects pr where pr.id = p
$$;

/** Required, visible input fields that are empty. The client runs the full engine; this is the server's backstop. */
create or replace function public.form_missing_required(def jsonb, vals jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(f ->> 'id'), '{}')
  from jsonb_array_elements(coalesce(def -> 'sections', '[]')) sec,
       jsonb_array_elements(coalesce(sec -> 'fields', '[]')) f
  where coalesce((f ->> 'required')::boolean, false)
    and f ->> 'type' not in ('info', 'computed')
    and public.form_condition_met(f -> 'showIf', vals)
    and public.form_value_empty(f, vals -> (f ->> 'id'))
$$;

/** Section ids whose input values differ between two versions. */
create or replace function public.form_changed_sections(def jsonb, before jsonb, after jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct sec ->> 'id'), '{}')
  from jsonb_array_elements(coalesce(def -> 'sections', '[]')) sec,
       jsonb_array_elements(coalesce(sec -> 'fields', '[]')) f
  where f ->> 'type' not in ('info', 'computed')
    and coalesce(before -> (f ->> 'id'), 'null'::jsonb) is distinct from coalesce(after -> (f ->> 'id'), 'null'::jsonb)
    and not (public.form_value_empty(f, before -> (f ->> 'id')) and public.form_value_empty(f, after -> (f ->> 'id')))
$$;

/** Void every valid signature whose slot attests to a changed section. Returns the new array and the voided ids. */
create or replace function public.form_void_signatures(def jsonb, sigs jsonb, touched text[], by_id text, at timestamptz,
                                                       out signatures jsonb, out voided text[])
language plpgsql immutable as $$
declare
  s jsonb;
  slot jsonb;
  hit boolean;
begin
  signatures := '[]'::jsonb;
  voided := '{}';
  for s in select * from jsonb_array_elements(coalesce(sigs, '[]')) loop
    hit := false;
    if coalesce((s ->> 'valid')::boolean, false) and cardinality(touched) > 0 then
      select x into slot from jsonb_array_elements(def -> 'signatures') x where x ->> 'id' = s ->> 'slot';
      if slot is not null then
        hit := (slot -> 'covers' = '"all"'::jsonb)
            or exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(slot -> 'covers') = 'array' then slot -> 'covers' else '[]' end) c
                       where c = any (touched));
      end if;
    end if;
    if hit then
      s := s || jsonb_build_object('valid', false, 'invalidatedAt', to_jsonb(at), 'invalidatedBy', by_id,
                                   'invalidatedReason', 'Signed information changed');
      voided := voided || (s ->> 'id');
    end if;
    signatures := signatures || jsonb_build_array(s);
  end loop;
end $$;

create or replace function public.template_definition(t_id text, t_version integer) returns jsonb
language sql stable security definer set search_path = public as $$
  select definition from public.form_templates where id = t_id and version = t_version
$$;

/** The crew list: ids ticked in the first visible personnel field (the same rule as the app's engine). */
create or replace function public.form_crew(def jsonb, vals jsonb) returns jsonb
language sql immutable as $$
  select coalesce((
    select vals -> (f.v ->> 'id')
    from jsonb_array_elements(coalesce(def -> 'sections', '[]')) with ordinality as sec(v, i),
         jsonb_array_elements(coalesce(sec.v -> 'fields', '[]')) with ordinality as f(v, j)
    where f.v ->> 'type' = 'personnel'
      and public.form_condition_met(f.v -> 'showIf', vals)
      and jsonb_typeof(vals -> (f.v ->> 'id')) = 'array'
    order by sec.i, f.j
    limit 1
  ), '[]'::jsonb)
$$;

/** Why a signature can't go in its slot, or null. Only the person who filed a form signs its "submitter" slot;
    approvals take the project's approver for that slot (never the filer), signing as themselves; crew slots take
    people on the crew list (or a visitor with no employee id). */
create or replace function public.form_signer_error(def jsonb, sigs jsonb, vals jsonb, submitted_by text, actor text, approvers jsonb) returns text
language plpgsql immutable as $$
declare
  s jsonb;
  slot jsonb;
  crew jsonb := public.form_crew(def, vals);
begin
  for s in select * from jsonb_array_elements(coalesce(sigs, '[]')) loop
    slot := null;
    select x into slot from jsonb_array_elements(coalesce(def -> 'signatures', '[]')) x where x ->> 'id' = s ->> 'slot';
    if slot is null then return 'Unknown signature slot ' || coalesce(s ->> 'slot', ''); end if;
    if slot ->> 'who' = 'submitter' and (s ->> 'signerId' is distinct from submitted_by or actor is distinct from submitted_by) then
      return 'Only the person who filed this form can sign ' || (slot ->> 'label');
    end if;
    if public.form_is_approval(slot) then
      if s ->> 'signerId' is not null and s ->> 'signerId' = submitted_by then
        return 'You can''t approve a form you filed (' || (slot ->> 'label') || ')';
      end if;
      if s ->> 'signerId' is null or not (coalesce(approvers -> (slot ->> 'who'), '[]'::jsonb) ? (s ->> 'signerId')) then
        return 'Only ' || case when slot ->> 'who' = 'pm' then 'the project''s PM' else 'the project''s superintendent or PM' end
            || ' can sign ' || (slot ->> 'label');
      end if;
      if actor is distinct from s ->> 'signerId' then
        return (slot ->> 'label') || ' is signed by the approver, from their own sign-in';
      end if;
    end if;
    if slot ->> 'who' = 'crew' and s ->> 'signerId' is not null and not (crew ? (s ->> 'signerId')) then
      return coalesce(s ->> 'signerName', 'This signer') || ' is not on the attendee list';
    end if;
  end loop;
  return null;
end $$;

/** Void crew signatures from people no longer on the crew list. */
create or replace function public.form_void_removed_crew(def jsonb, sigs jsonb, vals jsonb, by_id text, at timestamptz,
                                                         out signatures jsonb, out voided text[])
language plpgsql immutable as $$
declare
  s jsonb;
  crew jsonb := public.form_crew(def, vals);
  crew_slots text[];
begin
  select coalesce(array_agg(x ->> 'id'), '{}') into crew_slots
  from jsonb_array_elements(coalesce(def -> 'signatures', '[]')) x where x ->> 'who' = 'crew';
  signatures := '[]'::jsonb;
  voided := '{}';
  for s in select * from jsonb_array_elements(coalesce(sigs, '[]')) loop
    if coalesce((s ->> 'valid')::boolean, false) and (s ->> 'slot') = any (crew_slots)
       and s ->> 'signerId' is not null and not (crew ? (s ->> 'signerId')) then
      s := s || jsonb_build_object('valid', false, 'invalidatedAt', to_jsonb(at), 'invalidatedBy', by_id,
                                   'invalidatedReason', 'Removed from the attendee list');
      voided := voided || (s ->> 'id');
    end if;
    signatures := signatures || jsonb_build_array(s);
  end loop;
end $$;

/* ---------- submit ---------- */

create or replace function public.submit_form(payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.employees;
  sub    jsonb := payload -> 'submission';
  key    text := payload ->> 'idempotencyKey';
  pr     public.projects;
  tpl    public.form_templates;
  existing text;
  missing text[];
  new_id text;
  st     text;
  bad    text;
begin
  select * into me from public.employees where id = public.current_employee_id();
  if not found then raise exception 'Not signed in' using errcode = 'PT401'; end if;
  if key is null or key = '' then raise exception 'Missing idempotency key' using errcode = 'PT422'; end if;

  -- Already applied? Return the same record.
  select server_id into existing from public.sync_receipts where idempotency_key = key;
  if found then return jsonb_build_object('id', existing, 'duplicate', true); end if;

  if sub ->> 'submittedBy' is distinct from me.id then
    raise exception 'Signed in as someone else' using errcode = 'PT403';
  end if;
  select * into pr from public.projects where id = sub ->> 'projectId';
  if not found then raise exception 'Project not found' using errcode = 'PT404'; end if;
  if pr.status = 'closed' then raise exception 'Project is closed' using errcode = 'PT403'; end if;
  if not public.can_access_project(pr.id) then
    raise exception 'You are not assigned to this project' using errcode = 'PT403';
  end if;
  select * into tpl from public.form_templates where id = sub ->> 'templateId' and version = (sub ->> 'templateVersion')::int;
  if not found then raise exception 'Unknown form type' using errcode = 'PT422'; end if;

  missing := public.form_missing_required(tpl.definition, sub -> 'values');
  if cardinality(missing) > 0 then
    raise exception 'Form is incomplete: %', array_to_string(missing, ', ') using errcode = 'PT422';
  end if;
  bad := public.form_blocked(tpl.definition, sub -> 'values');
  if bad is not null then raise exception '%', bad using errcode = 'PT422'; end if;
  -- Everything but approvals is signed before it's filed; approvals go to the approver as a request.
  if cardinality(public.form_unsigned(tpl.definition, sub -> 'signatures', sub -> 'values', true)) > 0 then
    raise exception 'Form is missing required signatures' using errcode = 'PT422';
  end if;
  bad := public.form_signer_error(tpl.definition, sub -> 'signatures', sub -> 'values', me.id, me.id, public.project_approvers(pr.id, me.id));
  if bad is not null then raise exception '%', bad using errcode = 'PT422'; end if;
  st := public.form_slot_status(tpl.definition, sub -> 'signatures', sub -> 'values');
  if coalesce((tpl.definition ->> 'onePerProjectDay')::boolean, false) then
    select s.submitted_by_name into bad from public.submissions s
    where s.template_id = tpl.id and s.project_id = pr.id and s.form_date = (sub ->> 'formDate')::date;
    if found then
      raise exception '% already filed the % for % on %. Revise that one instead.', bad, tpl.name, pr.number, sub ->> 'formDate'
        using errcode = 'PT409';
    end if;
  end if;

  insert into public.submissions (
    id, idempotency_key, template_id, template_version, template_name, project_id, division_id,
    submitted_by, submitted_by_name, form_date, started_at, "values", signatures, attachments, context, status
  ) values (
    sub ->> 'id', key, tpl.id, tpl.version, tpl.name, pr.id, pr.division_id,
    me.id, me.first_name || ' ' || me.last_name, (sub ->> 'formDate')::date, (sub ->> 'startedAt')::timestamptz,
    coalesce(sub -> 'values', '{}'), coalesce(sub -> 'signatures', '[]'), coalesce(sub -> 'attachments', '[]'),
    sub -> 'context', st
  )
  on conflict (idempotency_key) do nothing
  returning id into new_id;

  if new_id is null then -- a concurrent retry won the race
    select id into existing from public.submissions where idempotency_key = key;
    return jsonb_build_object('id', existing, 'duplicate', true);
  end if;

  insert into public.submission_versions (id, submission_id, version, "values", signatures, attachments,
                                          edited_by, edited_by_name, reason)
  select new_id || '-v1', s.id, 1, s."values", s.signatures, s.attachments, me.id, s.submitted_by_name, 'Original submission'
  from public.submissions s where s.id = new_id;

  update public.submission_media m set submission_id = new_id
  where m.uploaded_by = me.id and m.submission_id is null
    and m.id in (select jsonb_array_elements(coalesce(sub -> 'attachments', '[]')) ->> 'id');

  perform public.sync_corrective_actions(new_id, me.id);

  insert into public.sync_receipts (idempotency_key, kind, server_id, employee_id) values (key, 'submission', new_id, me.id);
  return jsonb_build_object('id', new_id, 'duplicate', false);
end $$;

/* ---------- revise ---------- */

create or replace function public.revise_submission(payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.employees;
  key     text := payload ->> 'idempotencyKey';
  cur     public.submissions;
  def     jsonb;
  existing text;
  touched text[];
  voided  text[];
  sigs    jsonb;
  added   jsonb;
  ver     integer;
  now_ts  timestamptz := now();
  me_name text;
  bad     text;
  unticked text[];
begin
  select * into me from public.employees where id = public.current_employee_id();
  if not found then raise exception 'Not signed in' using errcode = 'PT401'; end if;
  me_name := me.first_name || ' ' || me.last_name;

  select server_id into existing from public.sync_receipts where idempotency_key = key;
  if found then return jsonb_build_object('id', existing, 'duplicate', true); end if;

  select * into cur from public.submissions where id = payload ->> 'submissionId' for update;
  if not found or not public.can_see_submission(cur.project_id, cur.submitted_by) then
    raise exception 'Form not found' using errcode = 'PT404';
  end if;
  if cur.version <> (payload ->> 'baseVersion')::int then
    raise exception '% revised this form after you opened it. Reopen it and try again.',
      coalesce(cur.revised_by_name, 'Someone') using errcode = 'PT409';
  end if;

  def := public.template_definition(cur.template_id, cur.template_version);
  -- The server decides which signatures the change voids; it doesn't trust the client's copy.
  touched := public.form_changed_sections(def, cur."values", payload -> 'values');
  select v.signatures, v.voided into sigs, voided
  from public.form_void_signatures(def, cur.signatures, touched, me.id, now_ts) v;
  -- Crew who were unticked lose their sign-in too.
  select v.signatures, v.voided into sigs, unticked
  from public.form_void_removed_crew(def, sigs, payload -> 'values', me.id, now_ts) v;
  voided := voided || unticked;

  select coalesce(jsonb_agg(s), '[]') into added
  from jsonb_array_elements(coalesce(payload -> 'signatures', '[]')) s
  where coalesce((s ->> 'valid')::boolean, false)
    and not exists (select 1 from jsonb_array_elements(sigs) k where k ->> 'id' = s ->> 'id');
  bad := public.form_signer_error(def, added, payload -> 'values', cur.submitted_by, me.id, public.project_approvers(cur.project_id, cur.submitted_by));
  if bad is not null then raise exception '%', bad using errcode = 'PT422'; end if;
  bad := public.form_blocked(def, payload -> 'values');
  if bad is not null then raise exception '%', bad using errcode = 'PT422'; end if;
  sigs := sigs || added;
  ver := cur.version + 1;

  update public.submissions set
    "values" = payload -> 'values',
    attachments = coalesce(payload -> 'attachments', '[]'),
    signatures = sigs,
    status = public.form_slot_status(def, sigs, payload -> 'values'),
    version = ver,
    revised_at = now_ts,
    revised_by = me.id,
    revised_by_name = me_name
  where id = cur.id;

  insert into public.submission_versions (id, submission_id, version, "values", signatures, attachments,
                                          edited_by, edited_by_name, edited_at, reason, changes, invalidated_signature_ids)
  values (cur.id || '-v' || ver, cur.id, ver, payload -> 'values', sigs, coalesce(payload -> 'attachments', '[]'),
          me.id, me_name, now_ts, coalesce(nullif(payload ->> 'reason', ''), 'Revised'),
          coalesce(payload -> 'changes', '[]'), voided);

  update public.submission_media m set submission_id = cur.id
  where m.uploaded_by = me.id and m.submission_id is null
    and m.id in (select jsonb_array_elements(coalesce(payload -> 'attachments', '[]')) ->> 'id');

  perform public.sync_corrective_actions(cur.id, me.id);

  insert into public.sync_receipts (idempotency_key, kind, server_id, employee_id) values (key, 'revision', cur.id, me.id);
  return jsonb_build_object('id', cur.id, 'duplicate', false, 'version', ver, 'voided', to_jsonb(voided));
end $$;

/* ---------- sign later (re-signing, a supervisor signing) ---------- */

create or replace function public.add_signatures(payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.employees;
  key     text := payload ->> 'idempotencyKey';
  cur     public.submissions;
  def     jsonb;
  existing text;
  added   jsonb;
  sigs    jsonb;
  ver     integer;
  me_name text;
  bad     text;
  approved text;
  reason  text;
begin
  select * into me from public.employees where id = public.current_employee_id();
  if not found then raise exception 'Not signed in' using errcode = 'PT401'; end if;
  me_name := me.first_name || ' ' || me.last_name;

  select server_id into existing from public.sync_receipts where idempotency_key = key;
  if found then return jsonb_build_object('id', existing, 'duplicate', true); end if;

  select * into cur from public.submissions where id = payload ->> 'submissionId' for update;
  if not found or not public.can_see_submission(cur.project_id, cur.submitted_by) then
    raise exception 'Form not found' using errcode = 'PT404';
  end if;
  def := public.template_definition(cur.template_id, cur.template_version);

  select coalesce(jsonb_agg(s), '[]') into added
  from jsonb_array_elements(coalesce(payload -> 'signatures', '[]')) s
  where not exists (select 1 from jsonb_array_elements(cur.signatures) k where k ->> 'id' = s ->> 'id');
  bad := public.form_signer_error(def, added, cur."values", cur.submitted_by, me.id, public.project_approvers(cur.project_id, cur.submitted_by));
  if bad is not null then raise exception '%', bad using errcode = 'PT422'; end if;
  -- A single-signer slot that already holds a valid signature is closed: no second approval on top of the first.
  select x ->> 'label' into bad
  from jsonb_array_elements(def -> 'signatures') x
  where not coalesce((x ->> 'multiple')::boolean, false) and x ->> 'who' <> 'crew'
    and exists (select 1 from jsonb_array_elements(added) a where a ->> 'slot' = x ->> 'id')
    and exists (select 1 from jsonb_array_elements(cur.signatures) o where o ->> 'slot' = x ->> 'id' and coalesce((o ->> 'valid')::boolean, false))
  limit 1;
  if bad is not null then raise exception '% is already signed', bad using errcode = 'PT409'; end if;
  sigs := cur.signatures || added;
  ver := cur.version + 1;

  -- What this was, for the history: an approval, a re-signing after a revision, or a signature collected later.
  select string_agg(distinct x ->> 'label', ', ') into approved
  from jsonb_array_elements(def -> 'signatures') x
  where public.form_is_approval(x) and exists (select 1 from jsonb_array_elements(added) a where a ->> 'slot' = x ->> 'id');
  reason := case
    when approved is not null then 'Approved (' || approved || ')'
    when exists (select 1 from jsonb_array_elements(added) a, jsonb_array_elements(cur.signatures) o
                 where o ->> 'slot' = a ->> 'slot' and o ->> 'signerId' = a ->> 'signerId' and not coalesce((o ->> 'valid')::boolean, false))
      then 'Re-signed after version ' || cur.version
    else 'Signed: ' || coalesce((select string_agg(distinct x ->> 'label', ', ') from jsonb_array_elements(def -> 'signatures') x
                                 where exists (select 1 from jsonb_array_elements(added) a where a ->> 'slot' = x ->> 'id')), me_name)
  end;

  update public.submissions set signatures = sigs, status = public.form_slot_status(def, sigs, cur."values"), version = ver
  where id = cur.id;

  insert into public.submission_versions (id, submission_id, version, "values", signatures, attachments,
                                          edited_by, edited_by_name, reason)
  values (cur.id || '-v' || ver, cur.id, ver, cur."values", sigs, cur.attachments, me.id, me_name, reason);

  insert into public.sync_receipts (idempotency_key, kind, server_id, employee_id) values (key, 'signature', cur.id, me.id);
  return jsonb_build_object('id', cur.id, 'duplicate', false, 'version', ver);
end $$;

revoke execute on function public.submit_form(jsonb), public.revise_submission(jsonb), public.add_signatures(jsonb) from public, anon;
grant execute on function public.submit_form(jsonb), public.revise_submission(jsonb), public.add_signatures(jsonb) to authenticated;
