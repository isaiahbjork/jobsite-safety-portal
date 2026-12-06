-- Named signers, signatures that don't bump the version, and after photos that match the before photos.
--
-- 1. A "worker" slot with namedBy (the crane operator, the rigger, the hot work operator, the fire watch, the worker
--    being oriented, the injured person) is signed by the person written in that field and nobody else: a roster
--    employee as their roster entry, anyone else by that exact name. An "independent" worker slot can't be signed
--    by the person who filed the form or by the project's superintendent or PM.
-- 2. A visitor's typed name on a crew slot can't be the name of someone on the roster: they sign as themselves.
-- 3. Adding signatures (an approval, a re-signing, a signature collected later) is an event in the history, not a
--    new version. Version numbers count content edits only, so "v2" and the Revised filter mean the content changed.
-- 4. Closing a corrective action whose item was photographed takes an after photo.

/** "  Wade   LUSK " -> "wade lusk" */
create or replace function public.norm_name(n text) returns text
language sql immutable as $$
  select lower(regexp_replace(btrim(coalesce(n, '')), '\s+', ' ', 'g'))
$$;

/** Who may sign each kind of approval on a project (never the person who filed the form), the project's approvers
    whoever filed it, and the company roster by name, for named-worker slots and visitor names. */
create or replace function public.project_approvers(p text, filer text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'supervisor', coalesce((select jsonb_agg(distinct x) from unnest(array[pr.superintendent_id, pr.pm_id]) x where x is not null and x <> filer), '[]'),
    'pm',         coalesce((select jsonb_agg(x) from unnest(array[pr.pm_id]) x where x is not null and x <> filer), '[]'),
    'approvers',  coalesce((select jsonb_agg(distinct x) from unnest(array[pr.superintendent_id, pr.pm_id]) x where x is not null), '[]'),
    'roster',     coalesce((select jsonb_object_agg(public.norm_name(e.first_name || ' ' || e.last_name), e.id)
                            from public.employees e where e.active), '{}')
  )
  from public.projects pr where pr.id = p
$$;

/** Why a signature can't go in its slot, or null. The same rules as the app's engine (signerError). */
create or replace function public.form_signer_error(def jsonb, sigs jsonb, vals jsonb, submitted_by text, actor text, approvers jsonb) returns text
language plpgsql immutable as $$
declare
  s       jsonb;
  slot    jsonb;
  crew    jsonb := public.form_crew(def, vals);
  roster  jsonb := coalesce(approvers -> 'roster', '{}'::jsonb);
  named   text;
  shown   text;
  label   text;
begin
  for s in select * from jsonb_array_elements(coalesce(sigs, '[]')) loop
    slot := null;
    select x into slot from jsonb_array_elements(coalesce(def -> 'signatures', '[]')) x where x ->> 'id' = s ->> 'slot';
    if slot is null then return 'Unknown signature slot ' || coalesce(s ->> 'slot', ''); end if;
    label := slot ->> 'label';
    if slot ->> 'who' = 'submitter' and (s ->> 'signerId' is distinct from submitted_by or actor is distinct from submitted_by) then
      return 'Only the person who filed this form can sign ' || label;
    end if;
    if public.form_is_approval(slot) then
      if s ->> 'signerId' is not null and s ->> 'signerId' = submitted_by then
        return 'You can''t approve a form you filed (' || label || ')';
      end if;
      if s ->> 'signerId' is null or not (coalesce(approvers -> (slot ->> 'who'), '[]'::jsonb) ? (s ->> 'signerId')) then
        return 'Only ' || case when slot ->> 'who' = 'pm' then 'the project''s PM' else 'the project''s superintendent or PM' end
            || ' can sign ' || label;
      end if;
      if actor is distinct from s ->> 'signerId' then
        return label || ' is signed by the approver, from their own sign-in';
      end if;
    end if;
    if slot ->> 'who' = 'crew' and s ->> 'signerId' is not null and not (crew ? (s ->> 'signerId')) then
      return coalesce(s ->> 'signerName', 'This signer') || ' is not on the attendee list';
    end if;
    if slot ->> 'who' = 'crew' and s ->> 'signerId' is null and roster ? public.norm_name(s ->> 'signerName') then
      return (s ->> 'signerName') || ' is on the company roster. Add them to the crew list instead of signing as a visitor.';
    end if;
    if slot ->> 'who' = 'worker' then
      if coalesce((slot ->> 'independent')::boolean, false) and s ->> 'signerId' is not null then
        if s ->> 'signerId' = submitted_by then
          return (s ->> 'signerName') || ' filed this form and can''t also sign ' || label;
        end if;
        if coalesce(approvers -> 'approvers', '[]'::jsonb) ? (s ->> 'signerId') then
          return (s ->> 'signerName') || ' approves this project''s forms and can''t sign ' || label;
        end if;
      end if;
      if slot ? 'namedBy' then
        shown := regexp_replace(btrim(coalesce(vals ->> (slot ->> 'namedBy'), '')), '\s+', ' ', 'g');
        named := public.norm_name(shown);
        if named = '' then return 'Fill in who signs ' || label || ' first'; end if;
        if public.norm_name(s ->> 'signerName') is distinct from named
           or (roster ->> named) is distinct from (s ->> 'signerId') then
          return label || ' is signed by ' || shown || ', the person named on the form';
        end if;
      end if;
    end if;
  end loop;
  return null;
end $$;

/* ---------- signatures are history events, not versions ---------- */

alter table public.submission_versions
  add column kind text not null default 'edit' check (kind in ('edit', 'signature'));
alter table public.submission_versions drop constraint submission_versions_submission_id_version_key;
create unique index submission_versions_one_edit_per_version on public.submission_versions (submission_id, version) where kind = 'edit';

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
  me_name text;
  bad     text;
  approved text;
  reason  text;
  n       integer;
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

  -- The content didn't change, so the version stays: the signatures are an event on this version.
  update public.submissions set signatures = sigs, status = public.form_slot_status(def, sigs, cur."values")
  where id = cur.id;

  select count(*) into n from public.submission_versions where submission_id = cur.id and kind = 'signature';
  insert into public.submission_versions (id, submission_id, version, kind, "values", signatures, attachments,
                                          edited_by, edited_by_name, reason)
  values (cur.id || '-v' || cur.version || '-s' || (n + 1), cur.id, cur.version, 'signature', cur."values", sigs, cur.attachments,
          me.id, me_name, reason);

  insert into public.sync_receipts (idempotency_key, kind, server_id, employee_id) values (key, 'signature', cur.id, me.id);
  return jsonb_build_object('id', cur.id, 'duplicate', false, 'version', cur.version);
end $$;

/* ---------- after photos ---------- */

create or replace function public.close_corrective_action(payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me       public.employees;
  key      text := payload ->> 'idempotencyKey';
  a        public.corrective_actions;
  sub      public.submissions;
  existing text;
begin
  select * into me from public.employees where id = public.current_employee_id();
  if not found then raise exception 'Not signed in' using errcode = 'PT401'; end if;
  if key is null or key = '' then raise exception 'Missing idempotency key' using errcode = 'PT422'; end if;

  select server_id into existing from public.sync_receipts where idempotency_key = key;
  if found then return jsonb_build_object('id', existing, 'duplicate', true); end if;

  select * into a from public.corrective_actions where id = payload ->> 'actionId' for update;
  if not found then raise exception 'Corrective action not found' using errcode = 'PT404'; end if;
  select * into sub from public.submissions where id = a.submission_id;
  if a.owner_id is distinct from me.id and not public.can_see_submission(sub.project_id, sub.submitted_by) then
    raise exception 'Corrective action not found' using errcode = 'PT404';
  end if;
  -- The person assigned closes it; so can the people who run the job.
  if a.owner_id is distinct from me.id and not (
       me.roles && array['superintendent', 'project_manager', 'project_engineer', 'division_manager', 'admin']::text[]
       and public.can_access_project(a.project_id)) then
    raise exception 'Only the person assigned, or the project''s supervisors, can close this action' using errcode = 'PT403';
  end if;
  if a.status = 'closed' then
    raise exception '% closed this action already', coalesce(a.closed_by_name, 'Someone') using errcode = 'PT409';
  end if;
  if btrim(coalesce(payload ->> 'note', '')) = '' then raise exception 'Say what was done' using errcode = 'PT422'; end if;
  -- The inspector photographed the problem, so the close shows the fix.
  if jsonb_array_length(coalesce(a.photos, '[]')) > 0 and jsonb_array_length(coalesce(payload -> 'photos', '[]')) = 0 then
    raise exception 'Add an after photo: the inspector photographed this one' using errcode = 'PT422';
  end if;

  update public.corrective_actions set
    status = 'closed', closed_at = now(), closed_by = me.id, closed_by_name = me.first_name || ' ' || me.last_name,
    close_note = btrim(payload ->> 'note'), close_photos = coalesce(payload -> 'photos', '[]')
  where id = a.id;

  -- The after photos belong to the inspection's record from now on, so whoever can see it can see them.
  update public.submission_media m set submission_id = a.submission_id
  where m.uploaded_by = me.id and m.submission_id is null
    and m.id in (select jsonb_array_elements(coalesce(payload -> 'photos', '[]')) ->> 'id');

  insert into public.sync_receipts (idempotency_key, kind, server_id, employee_id) values (key, 'action', a.id, me.id);
  return jsonb_build_object('id', a.id, 'duplicate', false);
end $$;
