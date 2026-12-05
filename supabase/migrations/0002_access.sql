-- Access model. Mirrors src/lib/access.ts exactly:
--   tiles      = union of role_tiles for the person's roles + extra_tiles - removed_tiles
--   projects   = company-wide roles (admin, hr, payroll, accounting) see all; otherwise assignment
--                (personnel, PM, superintendent), managing the division, a division manager in that
--                division, or an explicit project or division grant.
--   records    = your own forms always; anyone else's only with the Records tile on a project you can see.
-- Helpers are SECURITY DEFINER so policies can call them without recursing through RLS.

create or replace function public.current_employee_id() returns text
language sql stable security definer set search_path = public as $$
  select e.id from public.employees e where e.auth_user_id = auth.uid() and e.active
$$;

create or replace function public.has_role(r text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.employees e
    where e.id = public.current_employee_id() and r = any (e.roles)
  )
$$;

create or replace function public.is_company_wide() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.employees e
    where e.id = public.current_employee_id()
      and e.roles && array['admin','hr','payroll','accounting']::text[]
  )
$$;

create or replace function public.has_tile(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.employees e
    where e.id = public.current_employee_id()
      and not (t = any (e.removed_tiles))
      and (
        t = any (e.extra_tiles)
        or exists (select 1 from public.role_tiles rt where rt.role = any (e.roles) and t = any (rt.tiles))
      )
  )
$$;

create or replace function public.can_access_project(p text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  me public.employees;
  pr public.projects;
begin
  select * into me from public.employees where id = public.current_employee_id();
  if not found then return false; end if;
  select * into pr from public.projects where id = p;
  if not found then return false; end if;

  if me.roles && array['admin','hr','payroll','accounting']::text[] then return true; end if;
  if exists (select 1 from public.project_personnel pp where pp.project_id = pr.id and pp.employee_id = me.id) then return true; end if;
  if pr.pm_id = me.id or pr.superintendent_id = me.id then return true; end if;
  if exists (select 1 from public.divisions d where d.id = pr.division_id and d.manager_id = me.id) then return true; end if;
  if 'division_manager' = any (me.roles) and me.division_id = pr.division_id then return true; end if;
  if pr.id = any (me.project_grants) or pr.division_id = any (me.division_grants) then return true; end if;
  return false;
end $$;

create or replace function public.can_see_submission(sub_project text, sub_by text) returns boolean
language sql stable security definer set search_path = public as $$
  select sub_by = public.current_employee_id()
      or (public.has_tile('records') and public.can_access_project(sub_project))
$$;

/* ---------- privileges: signed-in users only; anon gets nothing ---------- */

revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

/* ---------- row level security ---------- */

alter table public.divisions                enable row level security;
alter table public.employees                enable row level security;
alter table public.projects                 enable row level security;
alter table public.project_personnel        enable row level security;
alter table public.role_tiles               enable row level security;
alter table public.toolbox_topics           enable row level security;
alter table public.form_templates           enable row level security;
alter table public.library_documents        enable row level security;
alter table public.library_document_history enable row level security;
alter table public.submissions              enable row level security;
alter table public.submission_versions      enable row level security;
alter table public.submission_media         enable row level security;
alter table public.sync_receipts            enable row level security;

-- Directory: every signed-in employee can read people, divisions, role tiles (names on forms, pickers).
create policy employees_read on public.employees for select to authenticated
  using (public.current_employee_id() is not null);
create policy employees_write on public.employees for all to authenticated
  using (public.has_tile('people')) with check (public.has_tile('people'));

create policy divisions_read on public.divisions for select to authenticated
  using (public.current_employee_id() is not null);
create policy divisions_write on public.divisions for all to authenticated
  using (public.has_tile('projects')) with check (public.has_tile('projects'));

create policy role_tiles_read on public.role_tiles for select to authenticated
  using (public.current_employee_id() is not null);
create policy role_tiles_write on public.role_tiles for all to authenticated
  using (public.has_tile('people')) with check (public.has_tile('people'));

-- Projects: the ones you can access; project and people admins see the full list.
create policy projects_read on public.projects for select to authenticated
  using (public.has_tile('projects') or public.has_tile('people') or public.can_access_project(id));
create policy projects_write on public.projects for all to authenticated
  using (public.has_tile('projects')) with check (public.has_tile('projects'));

create policy personnel_read on public.project_personnel for select to authenticated
  using (public.has_tile('projects') or public.has_tile('people') or public.can_access_project(project_id));
create policy personnel_write on public.project_personnel for all to authenticated
  using (public.has_tile('projects')) with check (public.has_tile('projects'));

-- Content everyone reads; library admins maintain.
create policy topics_read on public.toolbox_topics for select to authenticated
  using (public.current_employee_id() is not null);
create policy topics_write on public.toolbox_topics for all to authenticated
  using (public.has_tile('library_admin')) with check (public.has_tile('library_admin'));

create policy templates_read on public.form_templates for select to authenticated
  using (public.current_employee_id() is not null);
create policy templates_write on public.form_templates for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

create policy library_read on public.library_documents for select to authenticated
  using (public.current_employee_id() is not null);
create policy library_write on public.library_documents for all to authenticated
  using (public.has_tile('library_admin')) with check (public.has_tile('library_admin'));

create policy library_history_read on public.library_document_history for select to authenticated
  using (public.current_employee_id() is not null);
create policy library_history_write on public.library_document_history for insert to authenticated
  with check (public.has_tile('library_admin'));

-- Records: read through RLS; writes only through the RPCs in 0003 (no insert/update/delete policies).
create policy submissions_read on public.submissions for select to authenticated
  using (public.can_see_submission(project_id, submitted_by));

create policy versions_read on public.submission_versions for select to authenticated
  using (exists (select 1 from public.submissions s where s.id = submission_id));

create policy media_read on public.submission_media for select to authenticated
  using (
    uploaded_by = public.current_employee_id()
    or exists (select 1 from public.submissions s where s.id = submission_id)
  );
create policy media_insert on public.submission_media for insert to authenticated
  with check (uploaded_by = public.current_employee_id() and submission_id is null);
create policy media_update on public.submission_media for update to authenticated
  using (uploaded_by = public.current_employee_id() and submission_id is null)
  with check (uploaded_by = public.current_employee_id() and submission_id is null);

create policy receipts_read on public.sync_receipts for select to authenticated
  using (employee_id = public.current_employee_id());
