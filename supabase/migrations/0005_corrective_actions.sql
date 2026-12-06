-- Corrective actions as their own records, and the project activity every role's home is built from.
--
-- An inspection's corrective-action table creates one action per row when it's filed (submit_form and
-- revise_submission call sync_corrective_actions). From then on the action is worked on its own: the person
-- assigned closes it with a note and an "after" photo through close_corrective_action. Closing changes the
-- action, never the inspection, so the inspector's signature stands.

create table public.corrective_actions (
  id              text primary key,                    -- <submission id>.<row id>
  submission_id   text not null references public.submissions (id),
  row_id          text not null,
  template_id     text not null,
  form_date       date not null,
  project_id      text not null references public.projects (id),
  project_number  text not null default '',
  project_name    text not null default '',
  division_id     text not null references public.divisions (id),
  item_key        text,                                -- the checklist item it came from ("field.item")
  issue           text not null,
  note            text not null default '',            -- the inspector's note on the item
  photos          jsonb not null default '[]',         -- the inspector's photos of the item (attachments)
  owner_id        text references public.employees (id),
  due             date,
  status          text not null default 'open' check (status in ('open', 'closed')),
  created_at      timestamptz not null default now(),
  created_by      text not null references public.employees (id),
  created_by_name text not null,
  closed_at       timestamptz,
  closed_by       text references public.employees (id),
  closed_by_name  text,
  close_note      text,
  close_photos    jsonb not null default '[]',
  unique (submission_id, row_id),
  check (status = 'open' or (closed_at is not null and close_note is not null))
);
create index corrective_actions_owner on public.corrective_actions (owner_id, status);
create index corrective_actions_project on public.corrective_actions (project_id, status, due);

-- A closed action is history.
create or replace function public.corrective_actions_closed_locked() returns trigger
language plpgsql as $$
begin
  if old.status = 'closed' then
    raise exception 'A closed corrective action can''t be changed' using errcode = 'PT403';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger corrective_actions_closed_locked before update or delete on public.corrective_actions
  for each row execute function public.corrective_actions_closed_locked();

alter table public.corrective_actions enable row level security;
grant select on public.corrective_actions to authenticated;

-- Seen by the person it's assigned to, and by anyone who can see the inspection (submissions RLS applies in the
-- subquery). Writes only through the functions below.
create policy actions_read on public.corrective_actions for select to authenticated
  using (
    owner_id = public.current_employee_id()
    or exists (select 1 from public.submissions s where s.id = submission_id)
  );

-- The person assigned sees the inspector's photos of the item even without access to Records.
drop policy media_read on public.submission_media;
create policy media_read on public.submission_media for select to authenticated
  using (
    uploaded_by = public.current_employee_id()
    or exists (select 1 from public.submissions s where s.id = submission_id)
    or exists (select 1 from public.corrective_actions a
               where a.submission_id = submission_media.submission_id and a.owner_id = public.current_employee_id())
  );

alter table public.sync_receipts drop constraint sync_receipts_kind_check;
alter table public.sync_receipts add constraint sync_receipts_kind_check
  check (kind in ('submission', 'revision', 'signature', 'action'));

/* ---------- from the inspection's table to action records ---------- */

/** New rows become open actions ("Fixed on the spot" rows are filed closed). Open actions follow edits to their
    row; closed ones stay as they are; open actions whose row was removed go. Mirrors syncActions() in the engine. */
create or replace function public.sync_corrective_actions(sub_id text, actor text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  s          public.submissions;
  def        jsonb;
  tbl        jsonb;
  issue_col  text;
  r          jsonb;
  aid        text;
  item       text;
  ans        jsonb;
  fixed      boolean;
  actor_name text;
  kept       text[] := '{}';
begin
  select * into s from public.submissions where id = sub_id;
  if not found then return; end if;
  def := public.template_definition(s.template_id, s.template_version);
  select f into tbl
  from jsonb_array_elements(coalesce(def -> 'sections', '[]')) sec, jsonb_array_elements(coalesce(sec -> 'fields', '[]')) f
  where f ->> 'type' = 'table' and f ? 'actionsForFailed'
  limit 1;
  if tbl is null then return; end if;
  issue_col := coalesce(tbl #>> '{actionsForFailed,issueColumn}', 'issue');
  select first_name || ' ' || last_name into actor_name from public.employees where id = actor;

  for r in select * from jsonb_array_elements(coalesce(s."values" -> (tbl ->> 'id'), '[]')) loop
    continue when btrim(coalesce(r ->> issue_col, '')) = '';
    aid := s.id || '.' || (r ->> '_id');
    kept := kept || aid;
    item := nullif(r ->> '_item', '');
    ans := case when item is null then null else s."values" -> split_part(item, '.', 1) -> split_part(item, '.', 2) end;
    fixed := coalesce(r ->> 'status', '') in ('fixed', 'closed');
    insert into public.corrective_actions as a (
      id, submission_id, row_id, template_id, form_date, project_id, project_number, project_name, division_id,
      item_key, issue, note, photos, owner_id, due, status, created_by, created_by_name,
      closed_at, closed_by, closed_by_name, close_note
    ) values (
      aid, s.id, r ->> '_id', s.template_id, s.form_date, s.project_id,
      coalesce(s.context #>> '{project,number}', ''), coalesce(s.context #>> '{project,name}', ''), s.division_id,
      item, btrim(r ->> issue_col), coalesce(btrim(ans ->> 'note'), ''),
      coalesce((select jsonb_agg(x) from jsonb_array_elements(s.attachments) x where coalesce(ans -> 'photos', '[]') ? (x ->> 'id')), '[]'),
      nullif(r ->> 'owner', ''), nullif(r ->> 'due', '')::date,
      case when fixed then 'closed' else 'open' end, s.submitted_by, s.submitted_by_name,
      case when fixed then now() end, case when fixed then actor end, case when fixed then actor_name end,
      case when r ->> 'status' = 'fixed' then 'Fixed on the spot' when fixed then 'Closed on the inspection' end
    )
    on conflict (id) do update set
      issue = excluded.issue, note = excluded.note, photos = excluded.photos, owner_id = excluded.owner_id, due = excluded.due,
      status = excluded.status, closed_at = excluded.closed_at, closed_by = excluded.closed_by,
      closed_by_name = excluded.closed_by_name, close_note = excluded.close_note
    where a.status = 'open';
  end loop;

  delete from public.corrective_actions where submission_id = s.id and status = 'open' and not (id = any (kept));
end $$;

/* ---------- closing an action ---------- */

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

/* ---------- project activity ---------- */

/** Who filed the Daily Report and the toolbox talk on each project this person is on, since a date. No record
    contents and no Records tile needed, so an employee's home agrees with the foreman's about the same job. */
create or replace function public.project_activity(since date)
returns table (id text, project_id text, template_id text, form_date date, submitted_by text, submitted_by_name text,
               submitted_at timestamptz, status text, topic text)
language sql stable security definer set search_path = public as $$
  select s.id, s.project_id, s.template_id, s.form_date, s.submitted_by, s.submitted_by_name, s.submitted_at, s.status,
         case when s.template_id = 'toolbox-talk' then s."values" ->> 'topic' end
  from public.submissions s
  where s.form_date >= since
    and s.template_id in ('daily-report', 'toolbox-talk')
    and public.can_access_project(s.project_id)
  order by s.form_date desc, s.submitted_at desc
$$;

-- Functions are executable by PUBLIC unless revoked. The sync helper runs only inside the record functions.
revoke execute on function public.sync_corrective_actions(text, text) from public, anon, authenticated;
revoke execute on function public.close_corrective_action(jsonb), public.project_activity(date) from public, anon;
grant execute on function public.close_corrective_action(jsonb), public.project_activity(date) to authenticated;
