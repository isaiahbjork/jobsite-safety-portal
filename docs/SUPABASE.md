# Switching on Supabase

The live site runs on the in-browser **LocalAdapter** with sample company data. Production uses the
**SupabaseAdapter** (`src/lib/data/supabase/`). Both implement the same `DataAdapter` interface, so no
screen changes. The switch is two build-time variables.

## 1. Create the project

1. Create a Supabase project (the company's own account; the free tier is enough for a pilot, Pro for production backups).
2. **Auth → Providers → Email**: on. Turn off "Allow new users to sign up": accounts are invited, not self-created.
3. **Auth → URL configuration**: set the Site URL to the portal URL and add `<portal URL>/reset/new/` to the redirect allow list (password reset lands there).

## 2. Run the migrations

```bash
npx supabase link --project-ref <ref>
npx supabase db push                     # supabase/migrations/0001..0005
psql "$DATABASE_URL" -f supabase/seed/form_templates.sql   # the 11 form templates
```

| Migration | What it does |
| --- | --- |
| `0001_schema.sql` | Tables, locked system fields (trigger), append-only revision history |
| `0002_access.sql` | `has_role`, `has_tile`, `can_access_project`, RLS on every table |
| `0003_records_rpc.sql` | `submit_form`, `revise_submission`, `add_signatures` (idempotent, server-side checks: who may sign each slot, approvals by the project's superintendent or PM, critical-lift sign-off, over-capacity block) |
| `0004_storage.sql` | Private `library` and `submission-media` buckets and their policies |
| `0005_corrective_actions.sql` | Corrective actions as records (created from inspections, closed with a note and after photos), the assignee's read access to the inspector's photos, and `project_activity` for the role homes |
| `0006_named_signers.sql` | Named-worker slots signed only by the person the form names (never the filer or the project's approvers), no visitor signatures under a roster name, signatures as history events that don't bump the version, and an after photo to close an action the inspector photographed |

`supabase/seed/form_templates.sql` is generated from `src/lib/forms/templates`. A test fails if the two
drift; regenerate with `UPDATE_SEED=1 npm run test:rls`.

## 3. Load people and projects

Add divisions, employees, projects and topics (CSV import in the Table editor, or the admin screens once the
first administrator exists). For each employee, invite them from **Auth → Users → Invite**, then link the
login to the employee row:

```sql
update public.employees e set auth_user_id = u.id
from auth.users u where u.email = e.email and e.auth_user_id is null;
```

## 4. Point the app at it

In the GitHub repo: **Settings → Secrets and variables → Actions → Variables**

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the project's anon (public) key |

The anon key is public by design; every row is protected by RLS. Never put the `service_role` key in the
app. Re-run the deploy workflow. With both variables set, `src/lib/data/index.ts` loads the
SupabaseAdapter and the sign-in screen hides the test-user picker.

## Access model (RLS)

The same rules run in the browser (`src/lib/access.ts`, used by the LocalAdapter) and in Postgres
(`0002_access.sql`). The policies are tested on PGlite in CI (`supabase/tests/rls.test.ts`).

**Tiles** = the tiles of every role a person holds (`role_tiles`, editable) + their extra tiles − their removed tiles.
**Project access** = admin, HR, payroll and accounting see every project; everyone else sees projects they're
assigned to (crew, PM, superintendent), projects in a division they manage, and any project or division an
administrator granted them.

| Table | Read | Write |
| --- | --- | --- |
| `employees`, `divisions`, `role_tiles` | any active employee | People tile (employees, role tiles); Projects tile (divisions) |
| `projects`, `project_personnel` | projects you can access; Projects/People tiles see all | Projects tile |
| `toolbox_topics`, `library_documents` (+ history) | any active employee | Manage library tile |
| `form_templates` | any active employee | Administrator role |
| `submissions` | your own forms; otherwise Records tile **and** access to the project | only through `submit_form` / `revise_submission` / `add_signatures` |
| `submission_versions` | whoever can read the submission | written by the functions; append-only |
| `submission_media` | the uploader, or whoever can read the submission | uploader, until it's attached to a record |
| `sync_receipts` | your own | written by the functions |
| storage `library` | any active employee | Manage library tile |
| storage `submission-media` | your own folder, or media of a record you can read | your own folder (`<employee id>/…`) |

What the record functions check, so a modified client can't skip it:

- **submit_form**: signed in, submitting as yourself, project exists, isn't closed and you can access it,
  template exists, required visible fields are filled, required signatures are present. `submitted_at` and
  the submitter's name come from the server. A repeated idempotency key returns the original row.
- **revise_submission**: you can read the record and `baseVersion` is current (otherwise HTTP 409, the
  device asks the person to reopen). The server compares the values itself and voids every signature whose
  slot attests to a changed section, so the record goes back to "needs signatures".
- **add_signatures**: appends signatures (re-signing, a supervisor approving later) and recomputes completion.
  The content didn't change, so the version stays; the signatures are written to `submission_versions` as a
  `signature` event on that version.

Submission rows are never deleted by a cascade: closing a project or deactivating a person keeps every record.

## What stays the same

Offline behaviour does not change: forms go to the IndexedDB outbox first and the sync engine pushes them
with the same idempotency keys. If the signal drops after the server commits but before the phone hears back,
the retry gets `duplicate: true` and the same record id.
