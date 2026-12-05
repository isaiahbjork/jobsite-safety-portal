# Proposal notes

Answers to the questions in the job post, using this build as the reference.
Live: https://isaiahbjork.github.io/jobsite-safety-portal/

## Stack

- **Front end:** Next.js (App Router, TypeScript), Tailwind, static export. Installable PWA with a Workbox service
  worker. Hosted anywhere static (GitHub Pages here; Vercel, Netlify or Azure Static Web Apps for production).
- **Back end:** Supabase: Postgres with row-level security, Auth (email and password, invite-only, password
  reset), Storage for photos and safety documents, SQL functions for submitting and revising records.
- **Libraries:** pdf-lib (PDFs on the phone, offline), JSZip (bulk download), idb (IndexedDB), motion.
- **Why:** one codebase for phones and office desktops, no app-store releases, offline capable, and a database
  where access rules are enforced by the database rather than by screens. Monthly cost at 80 users is the
  Supabase Pro plan ($25) plus hosting (free to $20).

## Form engine approach

Forms are data, not screens. Each of the 11 forms is a JSON template: sections, typed fields, conditional fields,
checklists, tables, crew lists, photos, computed totals, and signature slots that say who signs and which sections
they vouch for. One renderer draws any template on a phone or a desktop; the record view and the PDF read the
same template. Validation, progress, diffs between versions and "which signatures does this edit void" are pure
functions with unit tests. A new form or a changed question is a template change and a version bump; old records
keep the version they were filed under.

## Offline sync approach

Every form saves to the phone as you type. Submitting puts it in an on-phone outbox with a unique key. The app
sends outbox items in order whenever there's signal (on submit, when the connection returns, when the app opens,
on a timer) and backs off when the server can't be reached. The server stores each key once, so a retry after a
dropped response can't create a duplicate. Photos are compressed on the phone first and upload with the form.
The screen always says where a form is: draft, waiting to send, sending, synced, or not accepted (with the reason).
Drafts and the outbox belong to the signed-in person, so a shared phone is safe.

## Testing

- Unit tests (Vitest) for the form engine and the sync engine, including lost responses, ordering, backoff and
  restarts (43).
- Database tests that run the real migrations on an in-memory Postgres (PGlite) and check access as each role,
  idempotent submits, stale revisions and locked fields (31).
- End-to-end tests (Playwright) on Chromium at phone and desktop widths and on WebKit as an iPhone: sign-in and reset, role access, filling and signing,
  autosave, offline submit then sync with no duplicate, records filters, bulk ZIP, revisions and re-signing (30 runs).
- All of it runs in GitHub Actions on every push; deploys only happen after the end-to-end suite passes.
- Before go-live: a two-week pilot on two jobs with real crews, on the phones they actually carry.

## Support and warranty

- 30 days of fixes for anything that doesn't work as specified, at no charge, starting at go-live.
- After that, optional monthly support (a block of hours) for template changes, new forms and small features,
  with same-business-day response on anything blocking the field.
- Handover: the repository, deployment and database belong to the company; README, setup guide for Supabase and
  a short admin guide (adding people, projects, documents and toolbox topics).

## Part 1/2/3 breakdown (rough hours)

| Part | Scope | Hours |
|---|---|---|
| **1** | Auth and password reset; roles (multiple per user) with admin control by tile, project and division; phone dashboard; PWA (manifest, icons, splash, offline shell); admin for employees, divisions and projects; schema and RLS | 45–60 |
| **2** | Safety library; project autofill; form engine and the 11 templates; toolbox topic library; autofill (person, time, project, GPS, weather, crew); multi-signer signatures; photos, files, notes; autosave; offline outbox and sync; PDF per form | 90–120 |
| **3** | Records calendar; search and filters; single and bulk ZIP download; revision history with diffs, prior versions and forced re-signing; records kept after project close; OneDrive copy (optional, +6–8) | 35–50 |
| | Testing, pilot support, deployment and handover | 20–25 |
| | **Total** | **190–255** |

The ranges depend mostly on how much the 11 paper forms change once crews see them on a phone.
