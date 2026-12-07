# Halvard Field: jobsite safety portal

A mobile-first employee portal for a commercial construction company of about 80 people. Field crews fill out
safety forms on their phones, with or without signal; office staff search, review, revise and download the
records. It installs to the home screen as a PWA.

![Signing in as the administrator, the office home, searching every record for "crane", then a crane lift plan down to its signatures](docs/walkthrough.gif)

**Case study (70 s)** · click the frame to play

[![Halvard Field case study video, 70 seconds](docs/case-study-poster.jpg)](https://isaiahbjork.github.io/jobsite-safety-portal/case-study.mp4)

**Installs on iPhone (48 s)** · recorded on an iPhone 13 Pro, click the frame to play

[![Halvard Field added to the home screen from Safari on an iPhone 13 Pro, opened full screen, and a Daily Report filed and signed, 48 seconds](docs/iphone-install-poster.jpg)](https://isaiahbjork.github.io/jobsite-safety-portal/iphone-install.mp4)

**Live:** https://isaiahbjork.github.io/jobsite-safety-portal/ · pick any role on the sign-in screen
(password for every test account: `hardhat`).

The live site runs on a sample company with test data stored in your browser (12 projects, 42 employees, 4
divisions, about 1,300 records from August to December). Nothing you do there leaves your device. The same build
switches to Supabase with two environment variables.

| Field (390 px) | | |
|---|---|---|
| ![Home](docs/screenshots/p1-home.png) | ![Inspection](docs/screenshots/p2-inspection.png) | ![Crew sign-in](docs/screenshots/p3-crew-signing.png) |

| Office (1440 px) | |
|---|---|
| ![Records](docs/screenshots/d2-records.png) | ![Revision history](docs/screenshots/d3-record-history.png) |
| ![Office home](docs/screenshots/d1-office-home.png) | ![Role access](docs/screenshots/d4-people-access.png) |

## What it does

**Part 1: people, access and the app**
- Email and password sign-in, password reset by email link (30-minute token).
- Ten roles (Employee, Foreman, Superintendent, Project Engineer, Project Manager, Division Manager, Payroll,
  Accounting, HR, Administrator). A person can hold several. Each role opens a set of tools ("tiles"), editable in
  a role-by-tile matrix; per-person overrides add or remove tiles and grant extra projects or whole divisions.
- Record visibility follows the job: your own forms always; others' with the Records tile on projects you're
  assigned to, manage, or were granted. Company-wide for Admin, HR, Payroll and Accounting.
- A home screen built around today and around what needs you, computed from the jobs you can see: the Daily Report
  button knows if it's started, filed, or waiting on your signature; this week's toolbox talk (the same answer for the
  foreman and the crew); approvals you owe; corrective actions assigned to you. Superintendents, PMs and the office
  also get jobs with no report yet, open actions on their jobs, incidents and records waiting on signatures.
- Admin screens for employees, divisions and projects (name, number, client, address, GPS with "use my location",
  division, PM, superintendent, personnel, dates, status, nearest hospital, muster point).
- Installable PWA: manifest scoped to the Pages base path, app icon, iOS splash screens for every current iPhone,
  home-screen shortcuts (Daily Report, Near Miss), Workbox service worker that precaches the whole app.

**Part 2: forms**
- Safety library: admins upload, replace (versioned, old versions kept), edit, reorder and remove documents;
  everyone views and downloads, offline too for the seeded PDFs.
- Project picker that fills the project number, name, address, superintendent and PM into every form.
- One template-driven form engine for all 11 forms: Daily Report, Toolbox Talk, Site Safety Inspection, JHA,
  Pre-Task Plan, Crane Lift / Pick Plan, Hot Work Permit, LOTO, Jobsite Orientation, Incident / Accident and Near
  Miss. Adding a form is adding a template, not a screen.
- Editable toolbox-talk topic library (16 topics); starting a talk from a topic prefills it.
- Autofill: employee name and number, start time, project, GPS (falls back to the project location), weather from
  Open-Meteo (no key; cached for offline), and the project's crew. System values are shown locked and can't be
  edited; the submit time is set by the server.
- Multi-signer e-signatures: each slot says who signs and what it attests to. Crew sign-in passes the phone from
  person to person and requires every ticked attendee; unticking someone drops or voids their signature. Visitors
  can sign crew slots by name, but never under the name of someone on the roster. Slots for a named worker (the crane
  operator, the rigger, the hot work operator, the fire watch, the worker being oriented) are signed by the person
  written in that field and nobody else, and never by the person who filed the form or the project's approvers.
  Only the person who filed a form signs its "submitted by" slot, so an office revision
  waits on them instead of letting the reviser sign in their place. Approval slots (a JHA's supervisor approval, an
  inspection's review, a critical lift's PM sign-off) resolve to the project's superintendent or PM, never the
  person who filed it and never a typed name; they don't hold up filing, they go to the approver's home as "Needs
  your approval", and the approver approves from the top of the record in one sheet, from their own sign-in. An
  approval is a signature on the version it approves, never a new version. All of this is checked in the app, the in-browser
  backend and the Postgres functions. Signers can type their name and tick an attestation instead of drawing.
- Safety logic in the templates: a crane pick over 100 % of chart capacity can't be submitted and over 75 % needs the
  PM's sign-off (both enforced in SQL too); one Daily Report per project per day (starting another opens the one
  already filed), and its "toolbox talk held?" answer checks against the talks on file (a Yes with none on file is
  flagged on the record, the PDF and the CSV); report dates and incident
  times can't be in the future. The JHA has a crew list that drives the crew review, hazard photos and risk levels.
- Corrective actions are records of their own: every inspection item marked at risk gets one, with an owner and a
  due date. The person assigned sees it on their home (overdue first) and all of their actions on Your actions, at
  any role, works it in an action sheet and closes it with a note and an "after" photo (required when the inspector
  photographed the item). Closing never edits the inspection, so the inspector's signature stands. Records has a
  Corrective actions view (open, closed newest first with who closed it, by person and project), inspections show
  their open actions, and the inspection PDF prints each action's live status and how it was closed.
- Camera photos compressed on the phone (longest edge 1600 px, JPEG 0.72), per-item photos on failed checklist
  items, file attachments up to 15 MB, notes.
- Autosave to the phone on every change (and on app switch), with a visible "Saved on this phone" time.
- Offline save with automatic sync (below), a visible sync state everywhere, and no duplicates.
- A PDF per record built in the browser with pdf-lib: the locked system context, every section, real table
  columns, photos, signatures (voided ones struck through), the history (versions, approvals, re-signing) and page
  numbers. The app, the PDF, the CSVs and the ZIP index use the same status words: Complete, Awaiting approval,
  Needs signatures.

**Part 3: records**
- Month/year calendar with per-day counts, filterable by project; tap a day to list it.
- Search and filters: full text across every month (project, people, anything written on the form, crew and signer
  names) with the matching words shown under each result and a month facet, plus division, date or range, form
  type, employee, completion, revised or not. Filters live in the URL, so Back returns to the same view and links can be shared.
- Single PDF download, bulk ZIP (JSZip) of the selection with an `index.csv`, CSV of the record list (full text,
  one column per field when filtered to one form, bare numbers with the unit in the header, ISO dates,
  formula-safe), and a crew hours CSV for payroll (one row per person per job per day, flagging anyone on two jobs).
- Revision history: submitter and time, who revised, when and why, a field-level diff, every prior version
  viewable and downloadable, and forced re-signing: editing a section voids the signatures that attest to it and
  the record shows "Needs signatures" until they're collected again. Version numbers count content edits only;
  approvals and re-signing show in the history as signature events.
- A refused item in the outbox (say, an approval the server wouldn't take) says why and can be opened to fix or
  taken out; a refused form goes back to the drafts, so nothing typed is lost.
- Records are kept when a project closes (closed projects still appear in Records; you just can't file new forms).
- Optional OneDrive copy: documented in [docs/ONEDRIVE.md](docs/ONEDRIVE.md), not built.

## Architecture

```
src/
  app/(app)/…        screens (static export, query params instead of dynamic routes)
  components/        UI kit (ui.tsx), shell, form renderer, signatures, record view
  lib/forms/         schema.ts, engine.ts (pure functions), templates/ (11 forms as data)
  lib/sync/          engine.ts: outbox, idempotency keys, backoff, single-flight flushing
  lib/data/          adapter.ts (the one interface), local/ (IndexedDB backend), supabase/
  lib/device/        on-device IndexedDB: drafts, outbox, photo blobs
  lib/pdf/           form-pdf.ts (pdf-lib)
supabase/
  migrations/        schema, access functions + RLS, record functions, storage
  tests/             RLS tests that run the real migrations on PGlite
tests/
  unit/              form engine, sync engine
  e2e/               Playwright at 390, 1440 and on iPhone WebKit
```

- **Next.js 16 (App Router, TypeScript), static export, Tailwind 4**, hosted on GitHub Pages under
  `/jobsite-safety-portal`. `BASE_PATH` changes the sub-path.
- **One data interface.** Every screen talks to `DataAdapter` (`src/lib/data/adapter.ts`). `LocalAdapter` keeps a
  full backend in the browser (IndexedDB) and enforces the same access rules as the database, so the live site
  behaves like production. `SupabaseAdapter` is the production backend; `src/lib/data/index.ts` picks one at
  build time.
- **Design.** Its own small brand (an H whose crossbar is a level vial; wordmark, app icon, splash screens).
  Paper background, hairline rules instead of cards, Geist and Geist Mono, one safety orange used for the main
  action and nothing else, 48 px+ targets, text at 4.5:1 or better for sunlight, sheets that slide up on phones and
  center on desktop, motion that respects reduced-motion.

## The form engine

A template is plain data (`src/lib/forms/schema.ts`): sections of typed fields (text, number, date/time, select,
radio, multiselect, yes/no, checklist, table, personnel, photos, files, toolbox topic, info and computed fields),
conditional visibility (`showIf`), signature slots with what they cover, and summary fields. In Supabase the same
JSON lives in `form_templates` (generated seed; a test fails if it drifts from the app).

`src/lib/forms/engine.ts` is pure functions with no React or storage: visibility, validation (required, ranges,
checklist notes on failed items, every-item checklists, table cells, crew signatures), per-item progress,
computed values, initial values and carry-forward (yesterday's subcontractors and equipment), human-readable
diffs, which signature slots a change voids, completion status and one-line summaries. The renderer
(`components/form/fields.tsx`) draws any template; the record view and the PDF read the same template.

## Offline sync

1. A form is a draft in IndexedDB on the phone, saved on every change. Drafts belong to the person who started
   them; on a shared phone nobody else sees or can submit them.
2. Submit moves it into the outbox with an idempotency key (the draft id). Photos stay on the phone until the
   item is sent.
3. The sync engine pushes outbox items in order whenever there's a connection: on submit, on `online`, when the app
   becomes visible, on a timer, and from the Sync sheet. Failures back off exponentially with jitter (2 s to 5 min,
   8 tries), a refusal (closed project, no access) is shown and not retried, and flushes are single-flight across
   tabs (Web Locks).
4. The server stores each idempotency key once (`sync_receipts` + a unique key on submissions), so a retry after a
   lost response returns the same record instead of a second one. Revisions carry the base version and are
   refused if someone else revised first.
5. The global indicator, an offline banner, per-form badges ("Waiting to send", "Sending", "Synced", "Not sent")
   and the outbox sheet show exactly what's on the phone.

## Access model (RLS)

Postgres enforces everything; the client only hides what you can't use. `supabase/migrations/0002_access.sql`
defines `has_role`, `has_tile` (role tiles + extra − removed) and `can_access_project`, mirroring
`src/lib/access.ts` line for line.

| Table | Read | Write |
|---|---|---|
| employees, divisions, projects | signed-in (projects scoped by access) | People tile / Projects tile |
| submissions | own, or Records tile + project access | only through `submit_form`, `revise_submission`, `add_signatures` |
| corrective_actions | the person assigned, or whoever can see the inspection | created by the record functions; closed only through `close_corrective_action` |
| submission_versions | as the submission | append-only, written by the functions |
| library_documents, toolbox_topics | signed-in | Manage library tile |
| storage `submission-media` | uploader's own folder; readers of the record | uploader |
| storage `library` | signed-in | Manage library tile |

Locked fields (submit time, start time, submitter, idempotency key, captured context) are protected by a trigger
even from the table owner. Details and setup: [docs/SUPABASE.md](docs/SUPABASE.md).

## Testing

```bash
npm install
npm run typecheck
npm run test:unit     # form engine, sync engine, photo storage, the in-browser backend's rules (59 tests)
npm run test:rls      # migrations on PGlite: RLS, approvals, corrective actions, idempotency, locked fields (46 tests)
npm run build         # static export + service worker
npm run test:e2e      # Playwright: Chromium 390 and 1440, WebKit iPhone 13 (45 runs)
```

End-to-end tests cover sign-in and password reset, role tiles, private drafts on a shared phone, a toolbox talk
with topic, a compressed photo, autosave across reload, pass-the-phone crew signatures and PDF download, a near
miss submitted offline and synced exactly once (Chromium; Playwright's WebKit offline mode also blocks the service
worker), the records calendar, filters, bulk ZIP and filters kept after Back, a revision that voids a signature
and is signed again, a JHA that waits on the superintendent's approval until she signs it from her own sign-in, a
corrective action closed with a note and a photo without changing the inspection, all-time search with match
snippets, and a PM's home that counts only his jobs. CI runs typecheck, unit and RLS tests on every push; the Pages workflow builds, runs the
Playwright suite and deploys.

## Performance

Lighthouse 12.8, mobile, on the live sign-in page (measured 2026-12-06, median of three runs):

| Performance | Accessibility | Best practices | SEO | LCP | TBT | CLS |
|---|---|---|---|---|---|---|
| 97 | 100 | 100 | 60 | 2.5 s | 70 ms | 0 |

SEO is 60 because the portal sends `noindex` on purpose: it's a company's internal tool, not a page to rank.

## Running it

```bash
npm install
npm run dev                 # http://localhost:3217/jobsite-safety-portal/
npm run build && npm run serve   # production build served under the base path
```

## Switching on Supabase

Create the project, run the five migrations and the template seed, then set `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY` as repository variables (or in `.env.local`). The next build uses
`SupabaseAdapter`; the test-user picker disappears. Step by step: [docs/SUPABASE.md](docs/SUPABASE.md).

## OneDrive copy (optional)

Documented, not built: a Supabase database webhook on new or revised submissions calls an Edge Function that
renders the PDF and uploads it with Microsoft Graph to `Safety Records/<Project>/<Year>/<Month>/`. See
[docs/ONEDRIVE.md](docs/ONEDRIVE.md).

## Production rollout

1. Supabase project on the company account (Pro for daily backups and point-in-time recovery), migrations, seed.
2. Import employees, divisions and projects from CSV; invite people by email (no self sign-up).
3. Pilot on two jobs for two weeks with their foremen and superintendent; adjust templates (they're data).
4. Roll out by division; the safety manager owns the toolbox topic library and safety documents.
5. Turn on the OneDrive copy if the office wants records mirrored there.

More: [docs/PROPOSAL_NOTES.md](docs/PROPOSAL_NOTES.md).

## Known limits

- The live site's backend runs in your browser, so data is per device; that's deliberate for a public preview.
- iOS doesn't support Background Sync; the outbox sends when the app is opened or comes back online.
- `submit_form` in SQL requires one signature per required slot; the stricter "every ticked crew member" rule is
  enforced in the app and the in-browser backend.
- Notifications on incidents, approvals and assigned corrective actions (email or push) are the next items on the
  roadmap, not built yet; they already show on the approver's and the assignee's home.

Designed and built by [Isaiah Bjorklund](https://isaiahbjork.com).
