# Optional: copy every record to OneDrive

Not built in this repository. This is the design, sized at about 6 to 8 hours.

## Flow

1. **Trigger.** A Supabase Database Webhook on `submission_versions` INSERT (every new record and every revision)
   calls an Edge Function `onedrive-copy` with the submission id and version.
2. **Render.** The function loads the submission, template and versions with the service role and builds the same
   PDF the app builds (`src/lib/pdf/form-pdf.ts` runs in Deno; photos come from the `submission-media` bucket).
3. **Upload.** Microsoft Graph, app-only auth (client credentials) to the company tenant:
   `PUT /drives/{drive-id}/root:/Safety Records/{project number} {project name}/{yyyy}/{mm}/{file name}:/content`.
   Files over 4 MB use an upload session. The file name is the one the app uses
   (`25-114_2026-12-04_DR_ab12cd34_v2.pdf`), so revisions sit next to the original.
4. **Record.** A row in `onedrive_copies (submission_id, version, drive_item_id, copied_at, error)` makes the job
   idempotent: a retried webhook with an existing row is a no-op.
5. **Retry.** Failures are written to the same table; a nightly cron (pg_cron) re-sends rows with an error.

## Setup the company does

- Azure app registration with `Files.ReadWrite.All` (application) and admin consent, scoped with
  `Sites.Selected` to the one SharePoint site that holds the drive.
- Secrets in Supabase: `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `ONEDRIVE_DRIVE_ID`.

## Why a copy and not the system of record

Access rules (who sees which project) live in Postgres RLS. A OneDrive folder is an archive for the office and
auditors; permissions there are set on the folder by the company's IT.
