-- Halvard Field: core schema.
-- Mirrors src/lib/data/types.ts (camelCase there, snake_case here). Text ids keep the same ids the
-- app already uses (emp-…, prj-…, sub-…); auth.users is linked through employees.auth_user_id.


/* ---------- people and places ---------- */

create table public.divisions (
  id          text primary key,
  code        text not null unique,
  name        text not null,
  manager_id  text, -- fk added below (circular with employees)
  created_at  timestamptz not null default now()
);

create table public.employees (
  id               text primary key,
  auth_user_id     uuid unique references auth.users (id) on delete set null,
  employee_number  text not null unique,
  first_name       text not null,
  last_name        text not null,
  email            text not null unique check (email = lower(email)),
  phone            text not null default '',
  title            text not null default '',
  trade            text,
  roles            text[] not null default '{employee}',
  division_id      text references public.divisions (id) on delete set null,
  active           boolean not null default true,
  hired_on         date not null default current_date,
  -- Access overrides set by an administrator, on top of the role defaults.
  extra_tiles      text[] not null default '{}',
  removed_tiles    text[] not null default '{}',
  project_grants   text[] not null default '{}',
  division_grants  text[] not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint employees_roles_known check (
    roles <@ array['employee','foreman','superintendent','project_engineer','project_manager',
                   'division_manager','payroll','accounting','hr','admin']::text[]
    and cardinality(roles) > 0
  )
);

alter table public.divisions
  add constraint divisions_manager_fk foreign key (manager_id) references public.employees (id) on delete set null;

create table public.projects (
  id                 text primary key,
  number             text not null unique,
  name               text not null,
  client             text not null default '',
  address_line1      text not null default '',
  city               text not null default '',
  state              text not null default '',
  zip                text not null default '',
  lat                double precision,
  lng                double precision,
  division_id        text not null references public.divisions (id),
  pm_id              text references public.employees (id) on delete set null,
  superintendent_id  text references public.employees (id) on delete set null,
  start_date         date not null,
  end_date           date,
  status             text not null default 'active'
                     check (status in ('preconstruction','active','on_hold','closed')),
  nearest_hospital   text,
  muster_point       text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table public.project_personnel (
  project_id   text not null references public.projects (id) on delete cascade,
  employee_id  text not null references public.employees (id) on delete cascade,
  primary key (project_id, employee_id)
);
create index project_personnel_employee on public.project_personnel (employee_id);

/* Role -> tile defaults. Editable by administrators (People & access). */
create table public.role_tiles (
  role   text primary key,
  tiles  text[] not null default '{}'
);

insert into public.role_tiles (role, tiles) values
  ('employee',          '{forms,toolbox,incident,library,my_forms}'),
  ('foreman',           '{forms,toolbox,incident,library,my_forms}'),
  ('superintendent',    '{forms,toolbox,incident,library,my_forms,records}'),
  ('project_engineer',  '{forms,incident,library,my_forms,records}'),
  ('project_manager',   '{forms,incident,library,my_forms,records,projects}'),
  ('division_manager',  '{incident,library,my_forms,records,projects}'),
  ('payroll',           '{library,records}'),
  ('accounting',        '{library,records}'),
  ('hr',                '{incident,library,records,people,library_admin}'),
  ('admin',             '{forms,toolbox,incident,library,my_forms,records,people,projects,library_admin}');

/* ---------- content ---------- */

create table public.toolbox_topics (
  id          text primary key,
  title       text not null,
  category    text not null default 'General',
  summary     text not null default '',
  points      text[] not null default '{}',
  active      boolean not null default true,
  updated_at  timestamptz not null default now()
);

-- Form templates are data. The app ships the same JSON (src/lib/forms/templates); seed/form_templates.sql
-- loads it. A new template version is a new row, so old records always render with the version they used.
create table public.form_templates (
  id          text not null,
  version     integer not null,
  name        text not null,
  definition  jsonb not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  primary key (id, version)
);

create table public.library_documents (
  id           text primary key,
  title        text not null,
  category     text not null check (category in ('manual','sds','policy','emergency','training')),
  description  text not null default '',
  file_name    text not null,
  mime_type    text not null,
  size         bigint not null default 0,
  version      integer not null default 1,
  sort_order   integer not null default 0,
  storage_path text,          -- object in the "library" bucket
  source_url   text,          -- or a static URL
  updated_at   timestamptz not null default now(),
  updated_by   text references public.employees (id) on delete set null,
  check (storage_path is not null or source_url is not null)
);

create table public.library_document_history (
  id            bigint generated always as identity primary key,
  document_id   text not null references public.library_documents (id) on delete cascade,
  version       integer not null,
  file_name     text not null,
  storage_path  text,
  updated_at    timestamptz not null,
  updated_by    text references public.employees (id) on delete set null,
  unique (document_id, version)
);

/* ---------- records ---------- */

create table public.submissions (
  id                text primary key,
  idempotency_key   text not null unique,
  template_id       text not null,
  template_version  integer not null,
  template_name     text not null default '',
  project_id        text not null references public.projects (id),
  division_id       text not null references public.divisions (id),
  submitted_by      text not null references public.employees (id),
  submitted_by_name text not null,
  form_date         date not null,
  started_at        timestamptz not null,
  submitted_at      timestamptz not null default now(), -- set by the server, never by the client
  "values"          jsonb not null default '{}',
  signatures        jsonb not null default '[]',
  attachments       jsonb not null default '[]',
  context           jsonb not null,
  status            text not null check (status in ('complete','needs_signatures')),
  version           integer not null default 1,
  revised_at        timestamptz,
  revised_by        text references public.employees (id),
  revised_by_name   text,
  search_text       text not null default '', -- kept by submissions_search_text() below
  foreign key (template_id, template_version) references public.form_templates (id, version)
);
create index submissions_project_date on public.submissions (project_id, form_date desc);
-- One Daily Report per project per day, so crew hours are never counted twice.
create unique index submissions_one_daily_report on public.submissions (project_id, form_date) where template_id = 'daily-report';

-- What the records search box matches: project, person and form name, the id, everything written on the form,
-- the names of the crew ticked on it and of everyone who signed.
create function public.submissions_search_text() returns trigger
language plpgsql as $$
begin
  new.search_text := lower(concat_ws(' ',
    new.context #>> '{project,name}', new.context #>> '{project,number}', new.submitted_by_name, new.template_name, new.id,
    new."values"::text,
    (select string_agg(e.first_name || ' ' || e.last_name, ' ') from public.employees e
      where new."values"::text like '%"' || e.id || '"%'),
    (select string_agg(s ->> 'signerName', ' ') from jsonb_array_elements(new.signatures) s)
  ));
  return new;
end $$;
create trigger submissions_search_text before insert or update of "values", signatures, context, submitted_by_name, template_name
  on public.submissions for each row execute function public.submissions_search_text();
create index submissions_submitted_by on public.submissions (submitted_by, submitted_at desc);
create index submissions_form_date on public.submissions (form_date desc);

-- Records stay forever: a project can close, people can leave, nothing cascades into submissions.

create table public.submission_versions (
  id                         text primary key,
  submission_id              text not null references public.submissions (id),
  version                    integer not null,
  "values"                   jsonb not null,
  signatures                 jsonb not null,
  attachments                jsonb not null,
  edited_by                  text not null references public.employees (id),
  edited_by_name             text not null,
  edited_at                  timestamptz not null default now(),
  reason                     text not null default '',
  changes                    jsonb not null default '[]',
  invalidated_signature_ids  text[] not null default '{}',
  unique (submission_id, version)
);

-- Photos and files: the blob lives in the "submission-media" bucket under <employee id>/<attachment id>.
create table public.submission_media (
  id             text primary key,         -- the attachment id the device generated
  submission_id  text references public.submissions (id),
  object_path    text not null unique,
  name           text not null,
  mime_type      text not null,
  size           bigint not null default 0,
  uploaded_by    text not null references public.employees (id),
  created_at     timestamptz not null default now()
);

-- One row per idempotency key the server has applied (submissions, revisions, signatures).
create table public.sync_receipts (
  idempotency_key  text primary key,
  kind             text not null check (kind in ('submission','revision','signature')),
  server_id        text not null,
  employee_id      text not null references public.employees (id),
  applied_at       timestamptz not null default now()
);

/* ---------- system fields are locked ---------- */

create or replace function public.lock_submission_system_fields() returns trigger
language plpgsql as $$
begin
  if new.submitted_at    is distinct from old.submitted_at
  or new.started_at      is distinct from old.started_at
  or new.submitted_by    is distinct from old.submitted_by
  or new.idempotency_key is distinct from old.idempotency_key
  or new.context         is distinct from old.context then
    raise exception 'System fields (submitted time, start time, submitter, context) cannot be changed'
      using errcode = 'PT403';
  end if;
  return new;
end $$;

create trigger submissions_lock_system_fields
  before update on public.submissions
  for each row execute function public.lock_submission_system_fields();

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger employees_touch before update on public.employees for each row execute function public.touch_updated_at();
create trigger projects_touch  before update on public.projects  for each row execute function public.touch_updated_at();

-- Versions are append-only.
create or replace function public.versions_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'Revision history is append-only' using errcode = 'PT403';
end $$;

create trigger submission_versions_append_only
  before update or delete on public.submission_versions
  for each row execute function public.versions_append_only();
