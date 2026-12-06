import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, freshDb, uid } from "./harness";

/*
  Company layout for these tests
    COM division (manager Dana)          IND division (manager Ivan)
      P1 Riverside Clinic                  P2 Ridge Distribution
        super Sam, PM Paula, crew Eli        PM Owen
        crew Ezra (employee)
    Hana (HR) and Ada (admin) are company-wide. Gail is an employee with a project grant on P2.
*/
const P = {
  ada: { id: "emp-ada", n: 1, roles: ["admin"], div: "div-com" },
  hana: { id: "emp-hana", n: 2, roles: ["hr"], div: null },
  dana: { id: "emp-dana", n: 3, roles: ["division_manager"], div: "div-com" },
  ivan: { id: "emp-ivan", n: 4, roles: ["division_manager"], div: "div-ind" },
  sam: { id: "emp-sam", n: 5, roles: ["superintendent"], div: "div-com" },
  paula: { id: "emp-paula", n: 6, roles: ["project_manager"], div: "div-com" },
  owen: { id: "emp-owen", n: 7, roles: ["project_manager"], div: "div-ind" },
  eli: { id: "emp-eli", n: 8, roles: ["foreman", "employee"], div: "div-com" },
  ezra: { id: "emp-ezra", n: 9, roles: ["employee"], div: "div-com" },
  gail: { id: "emp-gail", n: 10, roles: ["employee"], div: "div-com" },
  pat: { id: "emp-pat", n: 11, roles: ["payroll"], div: null },
} as const;
type Who = keyof typeof P;

let db: PGlite;

async function seed() {
  for (const [name, p] of Object.entries(P)) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [uid(p.n), `${name}@halvard.test`]);
  }
  await db.exec(`
    insert into public.divisions (id, code, name) values ('div-com', 'COM', 'Commercial'), ('div-ind', 'IND', 'Industrial');
  `);
  for (const [name, p] of Object.entries(P)) {
    await db.query(
      `insert into public.employees (id, auth_user_id, employee_number, first_name, last_name, email, roles, division_id, project_grants)
       values ($1, $2, $3, $4, 'Test', $5, $6, $7, $8)`,
      [p.id, uid(p.n), `E${100 + p.n}`, name[0].toUpperCase() + name.slice(1), `${name}@halvard.test`, p.roles, p.div, name === "gail" ? ["prj-2"] : []],
    );
  }
  await db.exec(`
    update public.divisions set manager_id = 'emp-dana' where id = 'div-com';
    update public.divisions set manager_id = 'emp-ivan' where id = 'div-ind';
    insert into public.projects (id, number, name, division_id, pm_id, superintendent_id, start_date, status)
    values ('prj-1', '24-101', 'Riverside Clinic', 'div-com', 'emp-paula', 'emp-sam', '2026-03-01', 'active'),
           ('prj-2', '24-207', 'Ridge Distribution', 'div-ind', 'emp-owen', null, '2026-04-01', 'active'),
           ('prj-3', '23-050', 'Old Library Reroof', 'div-com', 'emp-paula', 'emp-sam', '2025-01-01', 'closed');
    insert into public.project_personnel values ('prj-1', 'emp-eli'), ('prj-1', 'emp-ezra'), ('prj-3', 'emp-eli');
    insert into public.toolbox_topics (id, title) values ('tt-ladders', 'Ladder safety'), ('tt-heat', 'Heat illness');
  `);
}

let seq = 0;
function sig(slot: string, signer: string) {
  seq++;
  return { id: `sig-${seq}`, slot, signerId: signer, signerName: signer, signerRole: "", signedAt: "2026-11-02T14:00:00Z", strokes: [], width: 300, height: 120, valid: true };
}

function toolboxPayload(key: string, by: string, project = "prj-1", topic = "tt-ladders") {
  return {
    idempotencyKey: key,
    submission: {
      id: `sub-${key}`,
      idempotencyKey: key,
      templateId: "toolbox-talk",
      templateVersion: 2,
      projectId: project,
      divisionId: "div-com",
      submittedBy: by,
      submittedByName: "client says anything",
      formDate: "2026-11-02",
      startedAt: "2026-11-02T13:30:00Z",
      submittedAt: "1999-01-01T00:00:00Z", // ignored: the server sets it
      values: { topic, attendees: ["emp-eli", "emp-ezra"], duration: 10 },
      signatures: [sig("presenter", by), sig("crew", "emp-ezra")],
      attachments: [],
      context: { employee: { id: by }, project: { id: project, number: "24-101", name: "Riverside Clinic" }, startedAt: "2026-11-02T13:30:00Z", gps: null, weather: null },
    },
  };
}

const as = <T,>(who: Who | null, fn: () => Promise<T>) => asUser(db, who ? uid(P[who].n) : null, fn);
const submit = (who: Who, payload: unknown) =>
  as(who, async () => (await db.query<{ r: { id: string; duplicate: boolean } }>(`select public.submit_form($1::jsonb) as r`, [JSON.stringify(payload)])).rows[0].r);
const visibleIds = (who: Who) =>
  as(who, async () => (await db.query<{ id: string }>(`select id from public.submissions order by id`)).rows.map((r) => r.id));
const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as { message: string; code?: string };
  }
  throw new Error("expected an error");
};

beforeAll(async () => {
  db = await freshDb();
  await seed();
  // Eli (foreman on P1) files one; Ezra files one on P1; Gail (grant) files one on P2.
  await submit("eli", toolboxPayload("k-eli-1", "emp-eli"));
  await submit("ezra", toolboxPayload("k-ezra-1", "emp-ezra"));
  await submit("gail", { ...toolboxPayload("k-gail-1", "emp-gail", "prj-2"), submission: { ...toolboxPayload("k-gail-1", "emp-gail", "prj-2").submission, divisionId: "div-ind" } });
}, 60_000);

describe("records visibility (submissions RLS)", () => {
  it("an employee without the Records tile sees only their own forms", async () => {
    expect(await visibleIds("ezra")).toEqual(["sub-k-ezra-1"]);
    expect(await visibleIds("eli")).toEqual(["sub-k-eli-1"]);
  });

  it("the superintendent sees every record on their project, nothing elsewhere", async () => {
    expect(await visibleIds("sam")).toEqual(["sub-k-eli-1", "sub-k-ezra-1"]);
  });

  it("a PM in another division can't see the project's records", async () => {
    expect(await visibleIds("owen")).toEqual(["sub-k-gail-1"]);
  });

  it("division managers see their own division's projects only", async () => {
    expect(await visibleIds("dana")).toEqual(["sub-k-eli-1", "sub-k-ezra-1"]);
    expect(await visibleIds("ivan")).toEqual(["sub-k-gail-1"]);
  });

  it("HR, payroll and admins see every record", async () => {
    const all = ["sub-k-eli-1", "sub-k-ezra-1", "sub-k-gail-1"];
    expect(await visibleIds("hana")).toEqual(all);
    expect(await visibleIds("pat")).toEqual(all);
    expect(await visibleIds("ada")).toEqual(all);
  });

  it("removing the Records tile from a person hides other people's forms", async () => {
    await db.exec(`update public.employees set removed_tiles = '{records}' where id = 'emp-sam'`);
    expect(await visibleIds("sam")).toEqual([]);
    await db.exec(`update public.employees set removed_tiles = '{}' where id = 'emp-sam'`);
  });

  it("an anonymous or unknown user sees nothing", async () => {
    expect(await as(null, async () => (await db.query(`select id from public.submissions`)).rows)).toEqual([]);
    expect(await as(null, async () => (await db.query(`select id from public.employees`)).rows)).toEqual([]);
  });

  it("version history follows the record's visibility", async () => {
    const rows = await as("owen", async () => (await db.query<{ submission_id: string }>(`select submission_id from public.submission_versions`)).rows);
    expect(rows.map((r) => r.submission_id)).toEqual(["sub-k-gail-1"]);
  });
});

describe("writing records", () => {
  it("submitting twice with the same idempotency key returns the same row, once", async () => {
    const a = await submit("eli", toolboxPayload("k-dup", "emp-eli"));
    const b = await submit("eli", toolboxPayload("k-dup", "emp-eli"));
    expect(a).toEqual({ id: "sub-k-dup", duplicate: false });
    expect(b).toEqual({ id: "sub-k-dup", duplicate: true });
    const n = await db.query<{ n: number }>(`select count(*)::int as n from public.submissions where idempotency_key = 'k-dup'`);
    expect(n.rows[0].n).toBe(1);
  });

  it("the server sets submitted_at and the submitter name, not the client", async () => {
    const r = await db.query<{ submitted_at: Date; submitted_by_name: string }>(`select submitted_at, submitted_by_name from public.submissions where id = 'sub-k-dup'`);
    expect(r.rows[0].submitted_at.getFullYear()).toBeGreaterThan(2000);
    expect(r.rows[0].submitted_by_name).toBe("Eli Test");
  });

  it("can't insert or update submissions directly, only through the functions", async () => {
    const e = await errorOf(as("ada", () => db.query(`insert into public.submissions (id) values ('x')`)));
    expect(e.message).toMatch(/row-level security|violates|null value/);
    const upd = await as("ada", () => db.query(`update public.submissions set status = 'complete' where id = 'sub-k-eli-1'`));
    expect(upd.affectedRows ?? 0).toBe(0);
  });

  it("system timestamps are locked even for the table owner", async () => {
    const e = await errorOf(db.query(`update public.submissions set submitted_at = now() - interval '3 days' where id = 'sub-k-eli-1'`));
    expect(e.message).toMatch(/cannot be changed/);
  });

  it("refuses forms on projects you aren't on, closed projects, or as someone else", async () => {
    expect((await errorOf(submit("ezra", toolboxPayload("k-x1", "emp-ezra", "prj-2")))).message).toMatch(/not assigned/);
    expect((await errorOf(submit("eli", toolboxPayload("k-x2", "emp-eli", "prj-3")))).message).toMatch(/closed/);
    expect((await errorOf(submit("eli", toolboxPayload("k-x3", "emp-ezra")))).message).toMatch(/someone else/);
  });

  it("refuses incomplete forms and missing signatures", async () => {
    const p = toolboxPayload("k-x4", "emp-eli");
    const noTopic = { ...p, submission: { ...p.submission, values: { attendees: ["emp-eli"] } } };
    expect((await errorOf(submit("eli", noTopic))).message).toMatch(/incomplete: topic/);
    const p2 = toolboxPayload("k-x5", "emp-eli");
    const noCrew = { ...p2, submission: { ...p2.submission, signatures: [sig("presenter", "emp-eli")] } };
    expect((await errorOf(submit("eli", noCrew))).message).toMatch(/signatures/);
  });
});

describe("revisions", () => {
  const revise = (who: Who, payload: unknown) =>
    as(who, async () => (await db.query<{ r: { id: string; duplicate: boolean; version: number; voided: string[] } }>(`select public.revise_submission($1::jsonb) as r`, [JSON.stringify(payload)])).rows[0].r);

  it("a change to signed information voids the signatures that cover it and writes a version", async () => {
    const r = await revise("sam", {
      idempotencyKey: "rev-1",
      submissionId: "sub-k-ezra-1",
      baseVersion: 1,
      values: { topic: "tt-heat", attendees: ["emp-eli", "emp-ezra"], duration: 10 },
      signatures: [],
      attachments: [],
      reason: "Wrong topic picked",
      changes: [{ fieldId: "topic", label: "Today’s topic", section: "Topic", before: "Ladder safety", after: "Heat illness" }],
    });
    expect(r.version).toBe(2);
    expect(r.voided).toHaveLength(2); // presenter covers all, crew covers the topic section
    const s = await db.query<{ status: string; revised_by_name: string; signatures: { valid: boolean }[] }>(`select status, revised_by_name, signatures from public.submissions where id = 'sub-k-ezra-1'`);
    expect(s.rows[0].status).toBe("needs_signatures");
    expect(s.rows[0].revised_by_name).toBe("Sam Test");
    expect(s.rows[0].signatures.every((x) => !x.valid)).toBe(true);
    const v = await db.query<{ version: number; edited_by: string }>(`select version, edited_by from public.submission_versions where submission_id = 'sub-k-ezra-1' order by version`);
    expect(v.rows).toEqual([
      { version: 1, edited_by: "emp-ezra" },
      { version: 2, edited_by: "emp-sam" },
    ]);
  });

  it("a change outside the crew's section keeps the crew signatures", async () => {
    const r = await revise("sam", {
      idempotencyKey: "rev-2",
      submissionId: "sub-k-eli-1",
      baseVersion: 1,
      values: { topic: "tt-ladders", attendees: ["emp-eli", "emp-ezra"], duration: 10, photos: ["ph-talk"] },
      signatures: [],
      attachments: [],
      reason: "Added the photo",
    });
    expect(r.voided).toHaveLength(1); // presenter only
  });

  it("unticking someone voids their crew sign-in", async () => {
    const r = await revise("sam", {
      idempotencyKey: "rev-2b",
      submissionId: "sub-k-eli-1",
      baseVersion: 2,
      values: { topic: "tt-ladders", attendees: ["emp-eli"], duration: 10, photos: ["ph-talk"] },
      signatures: [],
      attachments: [],
      reason: "Ezra left before the talk",
    });
    expect(r.voided).toHaveLength(1);
    const s = await db.query<{ signatures: { slot: string; signerId: string; valid: boolean; invalidatedReason?: string }[] }>(`select signatures from public.submissions where id = 'sub-k-eli-1'`);
    const ezra = s.rows[0].signatures.find((x) => x.slot === "crew" && x.signerId === "emp-ezra")!;
    expect(ezra.valid).toBe(false);
    expect(ezra.invalidatedReason).toBe("Removed from the attendee list");
  });

  it("only the person who filed a form signs its submitter slot", async () => {
    // Sam revised Ezra's talk, which voided Ezra's presenter signature. Sam can't sign it in Ezra's place.
    const asSam = { ...sig("presenter", "emp-sam") };
    const asEzra = { ...sig("presenter", "emp-ezra") };
    const add = (who: Who, key: string, signatures: unknown[]) =>
      as(who, async () => (await db.query(`select public.add_signatures($1::jsonb) as r`, [JSON.stringify({ idempotencyKey: key, submissionId: "sub-k-ezra-1", signatures })])).rows);
    expect((await errorOf(add("sam", "sig-x1", [asSam]))).message).toMatch(/Only the person who filed/);
    expect((await errorOf(add("sam", "sig-x2", [asEzra]))).message).toMatch(/Only the person who filed/);
  });

  it("crew slots take only people on the attendee list", async () => {
    const e = await errorOf(
      as("ezra", async () => db.query(`select public.add_signatures($1::jsonb)`, [JSON.stringify({ idempotencyKey: "sig-x3", submissionId: "sub-k-ezra-1", signatures: [sig("crew", "emp-gail")] })])),
    );
    expect(e.message).toMatch(/not on the attendee list/);
  });

  it("a stale revision is rejected", async () => {
    const e = await errorOf(
      revise("sam", { idempotencyKey: "rev-3", submissionId: "sub-k-ezra-1", baseVersion: 1, values: {}, signatures: [], attachments: [], reason: "x" }),
    );
    expect(e.message).toMatch(/revised this form after you opened it/);
    expect(e.code).toBe("PT409");
  });

  it("replaying a revision is a no-op", async () => {
    const r = await revise("sam", { idempotencyKey: "rev-1", submissionId: "sub-k-ezra-1", baseVersion: 1, values: {}, signatures: [], attachments: [], reason: "x" });
    expect(r.duplicate).toBe(true);
    const n = await db.query<{ n: number }>(`select count(*)::int as n from public.submission_versions where submission_id = 'sub-k-ezra-1'`);
    expect(n.rows[0].n).toBe(2);
  });

  it("someone who can't see the record can't revise it", async () => {
    const e = await errorOf(revise("owen", { idempotencyKey: "rev-4", submissionId: "sub-k-eli-1", baseVersion: 2, values: {}, signatures: [], attachments: [], reason: "x" }));
    expect(e.code).toBe("PT404");
  });

  it("re-signing completes the record again", async () => {
    const r = await as("ezra", async () =>
      (await db.query<{ r: { version: number } }>(`select public.add_signatures($1::jsonb) as r`, [
        JSON.stringify({ idempotencyKey: "sig-1", submissionId: "sub-k-ezra-1", signatures: [sig("presenter", "emp-ezra"), sig("crew", "emp-eli")] }),
      ])).rows[0].r,
    );
    // Re-signing is a signature on the revised version, not a version of its own.
    expect(r.version).toBe(2);
    const s = await db.query<{ status: string; version: number }>(`select status, version from public.submissions where id = 'sub-k-ezra-1'`);
    expect(s.rows[0]).toEqual({ status: "complete", version: 2 });
    const h = await db.query<{ kind: string; version: number; reason: string }>(
      `select kind, version, reason from public.submission_versions where submission_id = 'sub-k-ezra-1' order by edited_at desc, kind desc limit 1`,
    );
    expect(h.rows[0]).toEqual({ kind: "signature", version: 2, reason: "Re-signed after version 2" });
  });

  it("records search covers what's written on the form and who's on it", async () => {
    const r = await db.query<{ search_text: string }>(`select search_text from public.submissions where id = 'sub-k-ezra-1'`);
    expect(r.rows[0].search_text).toContain("eli test"); // a crew member's name, not just their id
    expect(r.rows[0].search_text).toContain("tt-heat");
  });

  it("allows one daily report per project per day", async () => {
    const row = (id: string) =>
      db.query(
        `insert into public.submissions (id, idempotency_key, template_id, template_version, project_id, division_id, submitted_by, submitted_by_name, form_date, started_at, context, status)
         select $1, $1, id, version, 'prj-1', 'div-com', 'emp-eli', 'Eli Test', '2026-11-03', now(), '{}', 'complete' from public.form_templates where id = 'daily-report' order by version desc limit 1`,
        [id],
      );
    await row("dr-a");
    expect((await errorOf(row("dr-b"))).message).toMatch(/submissions_one_daily_report/);
  });

  it("history is append-only", async () => {
    const e = await errorOf(db.query(`delete from public.submission_versions where submission_id = 'sub-k-ezra-1'`));
    expect(e.message).toMatch(/append-only/);
  });
});

describe("directory and admin tables", () => {
  it("only the People tile can change employees", async () => {
    const r = await as("sam", () => db.query(`update public.employees set roles = '{admin}' where id = 'emp-sam'`));
    expect(r.affectedRows ?? 0).toBe(0);
    const r2 = await as("hana", () => db.query(`update public.employees set title = 'Lead' where id = 'emp-sam'`));
    expect(r2.affectedRows).toBe(1);
  });

  it("an extra tile grant works, a removed tile wins over the role", async () => {
    await db.exec(`update public.employees set extra_tiles = '{people}' where id = 'emp-eli'`);
    const r = await as("eli", () => db.query(`update public.employees set phone = '555' where id = 'emp-ezra'`));
    expect(r.affectedRows).toBe(1);
    await db.exec(`update public.employees set extra_tiles = '{}', removed_tiles = '{people}' where id = 'emp-hana'`);
    const r2 = await as("hana", () => db.query(`update public.employees set phone = '556' where id = 'emp-ezra'`));
    expect(r2.affectedRows ?? 0).toBe(0);
    await db.exec(`update public.employees set removed_tiles = '{}' where id = 'emp-hana'`);
  });

  it("employees see only their projects; project admins see all", async () => {
    const ezra = await as("ezra", async () => (await db.query<{ id: string }>(`select id from public.projects order by id`)).rows.map((r) => r.id));
    expect(ezra).toEqual(["prj-1"]);
    const gail = await as("gail", async () => (await db.query<{ id: string }>(`select id from public.projects order by id`)).rows.map((r) => r.id));
    expect(gail).toEqual(["prj-2"]);
    const ada = await as("ada", async () => (await db.query<{ id: string }>(`select id from public.projects order by id`)).rows.map((r) => r.id));
    expect(ada).toEqual(["prj-1", "prj-2", "prj-3"]);
  });

  it("closed projects keep their records visible", async () => {
    await db.exec(`update public.projects set status = 'closed' where id = 'prj-1'`);
    expect(await visibleIds("sam")).toContain("sub-k-eli-1");
    await db.exec(`update public.projects set status = 'active' where id = 'prj-1'`);
  });

  it("only project admins edit projects; only library admins edit topics and documents", async () => {
    const r = await as("eli", () => db.query(`update public.projects set name = 'x' where id = 'prj-1'`));
    expect(r.affectedRows ?? 0).toBe(0);
    const r2 = await as("paula", () => db.query(`update public.projects set client = 'Riverside Health' where id = 'prj-1'`));
    expect(r2.affectedRows).toBe(1);
    const e = await errorOf(as("sam", () => db.query(`insert into public.toolbox_topics (id, title) values ('tt-x', 'x')`)));
    expect(e.message).toMatch(/row-level security/);
    await as("hana", () => db.query(`insert into public.toolbox_topics (id, title) values ('tt-new', 'Trenching')`));
    const e2 = await errorOf(
      as("eli", () => db.query(`insert into public.library_documents (id, title, category, file_name, mime_type, source_url) values ('d1','x','sds','x.pdf','application/pdf','/x.pdf')`)),
    );
    expect(e2.message).toMatch(/row-level security/);
  });
});

describe("storage", () => {
  it("photos go in your own folder only; readers follow the record", async () => {
    await as("eli", () => db.query(`insert into storage.objects (bucket_id, name) values ('submission-media', 'emp-eli/ph-1')`));
    const e = await errorOf(as("eli", () => db.query(`insert into storage.objects (bucket_id, name) values ('submission-media', 'emp-ezra/ph-2')`)));
    expect(e.message).toMatch(/row-level security/);
    await as("eli", () => db.query(`insert into public.submission_media (id, object_path, name, mime_type, uploaded_by) values ('ph-1', 'emp-eli/ph-1', 'ph-1.jpg', 'image/jpeg', 'emp-eli')`));

    // Before it's attached to a record only Eli can read it.
    const seen = (who: Who) => as(who, async () => (await db.query(`select name from storage.objects where bucket_id = 'submission-media'`)).rows.length);
    expect(await seen("sam")).toBe(0);

    const p = toolboxPayload("k-photo", "emp-eli");
    await submit("eli", { ...p, submission: { ...p.submission, attachments: [{ id: "ph-1", fieldId: "photos", kind: "photo", name: "ph-1.jpg", mimeType: "image/jpeg", size: 1, takenAt: "2026-11-02T14:00:00Z" }] } });
    expect(await seen("sam")).toBe(1);
    expect(await seen("owen")).toBe(0);
  });

  it("only library admins upload to the library bucket", async () => {
    const e = await errorOf(as("eli", () => db.query(`insert into storage.objects (bucket_id, name) values ('library', 'x.pdf')`)));
    expect(e.message).toMatch(/row-level security/);
    await as("hana", () => db.query(`insert into storage.objects (bucket_id, name) values ('library', 'manual.pdf')`));
    expect(await as("ezra", async () => (await db.query(`select 1 from storage.objects where bucket_id = 'library'`)).rows.length)).toBe(1);
  });
});

/* ---------- approvals, corrective actions, project activity ---------- */

const rpcAs = <T,>(who: Who, fn: string, payload: unknown) =>
  as(who, async () => (await db.query<{ r: T }>(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(payload)])).rows[0].r);

function jhaPayload(key: string, by: Who, signatures: unknown[]) {
  return {
    idempotencyKey: key,
    submission: {
      id: `sub-${key}`,
      idempotencyKey: key,
      templateId: "jha",
      templateVersion: 4,
      projectId: "prj-1",
      divisionId: "div-com",
      submittedBy: P[by].id,
      submittedByName: "x",
      formDate: "2026-11-04",
      startedAt: "2026-11-04T13:30:00Z",
      values: {
        task: "Set steel joists, roof B",
        ppe: ["hard_hat", "harness"],
        crew: ["emp-eli", "emp-ezra"],
        steps: [{ _id: "s1", step: "Rig the bundle", hazards: "Struck-by", controls: "Tag lines, no one under the load", risk: "high" }],
      },
      signatures,
      attachments: [],
      context: { employee: { id: P[by].id }, project: { id: "prj-1", number: "24-101", name: "Riverside Clinic" }, startedAt: "2026-11-04T13:30:00Z", gps: null, weather: null },
    },
  };
}

function cranePayload(key: string, load: number, signatures?: unknown[], named: { operator?: string; signal?: string } = {}) {
  return {
    idempotencyKey: key,
    submission: {
      id: `sub-${key}`,
      idempotencyKey: key,
      templateId: "crane-lift",
      templateVersion: 5,
      projectId: "prj-1",
      divisionId: "div-com",
      submittedBy: "emp-sam",
      submittedByName: "x",
      formDate: "2026-11-04",
      startedAt: "2026-11-04T13:30:00Z",
      values: {
        crane: "Grove GMK5150L", operator: named.operator ?? "Curt Lassiter", operator_cert: "NCCCO 12345", signal: named.signal ?? "Eli Test", load_desc: "RTU-2",
        load_weight: load, rigging_weight: 500, radius: 55, chart_capacity: 8000, ground: "mats", power_lines: false,
        precheck: { exclusion: { r: "pass" }, rigging_inspected: { r: "pass" }, taglines: { r: "pass" }, comms: { r: "pass" }, meeting: { r: "pass" } },
      },
      // The rental operator isn't on the roster and signs by the name on the plan; the rigger is Eli, from the roster.
      signatures: signatures ?? [sig("supervisor", "emp-sam"), { ...sig("operator", "x"), signerId: null, signerName: "Curt Lassiter" }, { ...sig("rigger", "emp-eli"), signerName: "Eli Test" }],
      attachments: [],
      context: { employee: { id: "emp-sam" }, project: { id: "prj-1", number: "24-101", name: "Riverside Clinic" }, startedAt: "2026-11-04T13:30:00Z", gps: null, weather: null },
    },
  };
}

describe("approval slots", () => {
  it("the person filing can't approve their own form", async () => {
    const e = await errorOf(submit("eli", jhaPayload("k-jha-self", "eli", [sig("preparer", "emp-eli"), sig("crew", "emp-ezra"), sig("supervisor", "emp-eli")])));
    expect(e.message).toMatch(/can't approve a form you filed/);
  });

  it("an approval is signed by the project's approver, as themselves, never by a typed name", async () => {
    const asSam = await errorOf(submit("eli", jhaPayload("k-jha-sam", "eli", [sig("preparer", "emp-eli"), sig("crew", "emp-ezra"), sig("supervisor", "emp-sam")])));
    expect(asSam.message).toMatch(/signed by the approver, from their own sign-in/);
    const crewMate = await errorOf(submit("eli", jhaPayload("k-jha-ezra", "eli", [sig("preparer", "emp-eli"), sig("crew", "emp-ezra"), sig("supervisor", "emp-ezra")])));
    expect(crewMate.message).toMatch(/Only the project's superintendent or PM/);
    const typed = await errorOf(submit("eli", jhaPayload("k-jha-typed", "eli", [sig("preparer", "emp-eli"), sig("crew", "emp-ezra"), { ...sig("supervisor", "Visitor"), signerId: null }])));
    expect(typed.message).toMatch(/Only the project's superintendent or PM/);
  });

  it("an approval doesn't hold up filing: the record waits on the approver, who signs once", async () => {
    await submit("eli", jhaPayload("k-jha-ok", "eli", [sig("preparer", "emp-eli"), sig("crew", "emp-ezra")]));
    const status = async () => (await db.query<{ status: string }>(`select status from public.submissions where id = 'sub-k-jha-ok'`)).rows[0].status;
    expect(await status()).toBe("needs_signatures");

    const ezra = await errorOf(rpcAs("ezra", "add_signatures", { idempotencyKey: "ap-1", submissionId: "sub-k-jha-ok", signatures: [sig("supervisor", "emp-ezra")] }));
    expect(ezra.message).toMatch(/not found|Only the project's/);
    await rpcAs("sam", "add_signatures", { idempotencyKey: "ap-2", submissionId: "sub-k-jha-ok", signatures: [sig("supervisor", "emp-sam")] });
    expect(await status()).toBe("complete");
    // The approval is an event on version 1: the version only moves when the content changes.
    const v = await db.query<{ reason: string; edited_by: string; kind: string; version: number }>(
      `select reason, edited_by, kind, version from public.submission_versions where submission_id = 'sub-k-jha-ok' order by edited_at desc, kind desc limit 1`,
    );
    expect(v.rows[0]).toEqual({ reason: "Approved (Supervisor approval)", edited_by: "emp-sam", kind: "signature", version: 1 });
    expect((await db.query<{ version: number }>(`select version from public.submissions where id = 'sub-k-jha-ok'`)).rows[0].version).toBe(1);

    const again = await errorOf(rpcAs("paula", "add_signatures", { idempotencyKey: "ap-3", submissionId: "sub-k-jha-ok", signatures: [sig("supervisor", "emp-paula")] }));
    expect(again.message).toMatch(/already signed/);
    expect(again.code).toBe("PT409");
  });

  it("a critical lift needs the PM's own sign-off, and a pick over chart capacity is refused", async () => {
    await submit("sam", cranePayload("k-crane-87", 6500)); // (6500 + 500) / 8000 = 87.5 %
    const row = async () => (await db.query<{ status: string }>(`select status from public.submissions where id = 'sub-k-crane-87'`)).rows[0].status;
    expect(await row()).toBe("needs_signatures");
    const notPm = await errorOf(rpcAs("eli", "add_signatures", { idempotencyKey: "pm-1", submissionId: "sub-k-crane-87", signatures: [sig("pm", "emp-eli")] }));
    expect(notPm.message).toMatch(/not found|Only the project's PM/);
    await rpcAs("paula", "add_signatures", { idempotencyKey: "pm-2", submissionId: "sub-k-crane-87", signatures: [sig("pm", "emp-paula")] });
    expect(await row()).toBe("complete");

    const over = await errorOf(submit("sam", cranePayload("k-crane-125", 9500))); // 125 %
    expect(over.message).toMatch(/Over the crane’s chart capacity/);
    await submit("sam", cranePayload("k-crane-50", 3500)); // 50 %: no PM sign-off needed
    expect((await db.query<{ status: string }>(`select status from public.submissions where id = 'sub-k-crane-50'`)).rows[0].status).toBe("complete");
  });
});

describe("named signers", () => {
  const sup = () => sig("supervisor", "emp-sam");
  const operator = (signerId: string | null, signerName: string) => ({ ...sig("operator", "x"), signerId, signerName });
  const rigger = (signerId: string | null, signerName: string) => ({ ...sig("rigger", "x"), signerId, signerName });

  it("the crane operator and rigger sign as the people the plan names, and nobody else", async () => {
    const typo = await errorOf(submit("sam", cranePayload("k-n1", 3500, [sup(), operator(null, "Someone Else"), rigger("emp-eli", "Eli Test")])));
    expect(typo.message).toMatch(/Crane operator is signed by Curt Lassiter, the person named on the form/);
    const typedRoster = await errorOf(submit("sam", cranePayload("k-n2", 3500, [sup(), operator(null, "Curt Lassiter"), rigger(null, "Eli Test")])));
    expect(typedRoster.message).toMatch(/Rigger \/ signal person is signed by Eli Test/);
    await submit("sam", cranePayload("k-n3", 3500, [sup(), operator(null, "  curt   LASSITER "), rigger("emp-eli", "Eli Test")]));
  });

  it("the filer and the project's approvers never fill a field slot", async () => {
    const filer = await errorOf(submit("sam", cranePayload("k-n4", 3500, [sup(), operator("emp-sam", "Sam Test"), rigger("emp-eli", "Eli Test")], { operator: "Sam Test" })));
    expect(filer.message).toMatch(/filed this form and can't also sign Crane operator/);
    const pm = await errorOf(submit("sam", cranePayload("k-n5", 3500, [sup(), operator(null, "Curt Lassiter"), rigger("emp-paula", "Paula Test")], { signal: "Paula Test" })));
    expect(pm.message).toMatch(/approves this project's forms/);
  });

  it("a visitor can't sign a crew slot under a roster name", async () => {
    const e = await errorOf(submit("eli", jhaPayload("k-jha-visitor", "eli", [sig("preparer", "emp-eli"), sig("crew", "emp-ezra"), { ...sig("crew", "x"), signerId: null, signerName: "sam test" }])));
    expect(e.message).toMatch(/on the company roster/);
  });
});

describe("corrective actions", () => {
  const checklist = (fail?: string) =>
    Object.fromEntries(
      ["housekeeping", "fall", "access", "electrical", "excavation", "ppe", "fire", "equipment"].map((s) => [`${s}_items`, s === "housekeeping" && fail ? { walkways: { r: "fail", note: fail } } : { x: { r: "pass" } }]),
    );
  const inspection = (key: string, rows: unknown[]) => ({
    idempotencyKey: key,
    submission: {
      id: `sub-${key}`,
      idempotencyKey: key,
      templateId: "site-inspection",
      templateVersion: 7,
      projectId: "prj-1",
      divisionId: "div-com",
      submittedBy: "emp-sam",
      submittedByName: "x",
      formDate: "2026-11-04",
      startedAt: "2026-11-04T13:30:00Z",
      values: { ...checklist("Stair 2 blocked by drywall carts"), corrective: rows },
      signatures: [sig("inspector", "emp-sam")],
      attachments: [],
      context: { employee: { id: "emp-sam" }, project: { id: "prj-1", number: "24-101", name: "Riverside Clinic" }, startedAt: "2026-11-04T13:30:00Z", gps: null, weather: null },
    },
  });
  const rows = [
    { _id: "c1", _item: "housekeeping_items.walkways", issue: "Walkways clear: stair 2 blocked", owner: "emp-eli", due: "2026-11-05", status: "open" },
    { _id: "c2", issue: "Extinguisher tag out of date", owner: "emp-ezra", due: "2026-11-04", status: "fixed" },
  ];
  const actionsSeenBy = (who: Who) =>
    as(who, async () => (await db.query<{ id: string; status: string }>(`select id, status from public.corrective_actions order by id`)).rows);

  beforeAll(async () => {
    await submit("sam", inspection("k-insp", rows));
  });

  it("filing an inspection creates one action per row; fixed-on-the-spot rows are filed closed", async () => {
    const all = await actionsSeenBy("sam");
    expect(all).toEqual([
      { id: "sub-k-insp.c1", status: "open" },
      { id: "sub-k-insp.c2", status: "closed" },
    ]);
    const c1 = await db.query<{ note: string; owner_id: string; close_note: string | null }>(`select note, owner_id, close_note from public.corrective_actions where id = 'sub-k-insp.c1'`);
    expect(c1.rows[0]).toEqual({ note: "Stair 2 blocked by drywall carts", owner_id: "emp-eli", close_note: null });
  });

  it("the person assigned sees their action without seeing the inspection; others don't", async () => {
    expect((await actionsSeenBy("eli")).map((a) => a.id)).toEqual(["sub-k-insp.c1"]);
    expect(await visibleIds("eli")).not.toContain("sub-k-insp");
    expect((await actionsSeenBy("ezra")).map((a) => a.id)).toEqual(["sub-k-insp.c2"]);
    expect(await actionsSeenBy("owen")).toEqual([]);
  });

  it("someone else can't close it; the person assigned closes it once, idempotently, without touching the inspection", async () => {
    const before = await db.query<{ version: number; status: string; signatures: unknown[] }>(`select version, status, signatures from public.submissions where id = 'sub-k-insp'`);
    const ezra = await errorOf(rpcAs("ezra", "close_corrective_action", { idempotencyKey: "ca-0", actionId: "sub-k-insp.c1", note: "Done" }));
    expect(ezra.code).toBe("PT404");
    const noNote = await errorOf(rpcAs("eli", "close_corrective_action", { idempotencyKey: "ca-1", actionId: "sub-k-insp.c1", note: " " }));
    expect(noNote.message).toMatch(/Say what was done/);

    const r = await rpcAs<{ duplicate: boolean }>("eli", "close_corrective_action", { idempotencyKey: "ca-2", actionId: "sub-k-insp.c1", note: "Carts moved to the laydown room", photos: [] });
    expect(r.duplicate).toBe(false);
    expect((await rpcAs<{ duplicate: boolean }>("eli", "close_corrective_action", { idempotencyKey: "ca-2", actionId: "sub-k-insp.c1", note: "x" })).duplicate).toBe(true);
    const twice = await errorOf(rpcAs("sam", "close_corrective_action", { idempotencyKey: "ca-3", actionId: "sub-k-insp.c1", note: "x" }));
    expect(twice.code).toBe("PT409");

    const a = await db.query<{ status: string; closed_by: string; close_note: string }>(`select status, closed_by, close_note from public.corrective_actions where id = 'sub-k-insp.c1'`);
    expect(a.rows[0]).toEqual({ status: "closed", closed_by: "emp-eli", close_note: "Carts moved to the laydown room" });
    const after = await db.query<{ version: number; status: string; signatures: unknown[] }>(`select version, status, signatures from public.submissions where id = 'sub-k-insp'`);
    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it("actions can't be written directly, and a closed one is history", async () => {
    const upd = await errorOf(as("sam", () => db.query(`update public.corrective_actions set status = 'open' where id = 'sub-k-insp.c1'`)));
    expect(upd.message).toMatch(/permission denied/);
    const e = await errorOf(db.query(`update public.corrective_actions set issue = 'x' where id = 'sub-k-insp.c1'`));
    expect(e.message).toMatch(/closed corrective action/);
  });

  it("closing an action the inspector photographed takes an after photo", async () => {
    await submit("sam", inspection("k-insp-ph", [{ _id: "p1", issue: "Re-cover the shaft hole", owner: "emp-eli", due: "2026-11-06", status: "open" }]));
    await db.query(`update public.corrective_actions set photos = '[{"id":"ph-before","name":"before.jpg"}]' where id = 'sub-k-insp-ph.p1'`);
    const none = await errorOf(rpcAs("eli", "close_corrective_action", { idempotencyKey: "ph-1", actionId: "sub-k-insp-ph.p1", note: "Re-covered", photos: [] }));
    expect(none.message).toMatch(/Add an after photo/);
    await rpcAs("eli", "close_corrective_action", { idempotencyKey: "ph-2", actionId: "sub-k-insp-ph.p1", note: "Re-covered", photos: [{ id: "ph-after", name: "after.jpg" }] });
    expect((await db.query<{ status: string }>(`select status from public.corrective_actions where id = 'sub-k-insp-ph.p1'`)).rows[0].status).toBe("closed");
  });

  it("a revision adds actions for new rows and keeps closed ones", async () => {
    await rpcAs("paula", "revise_submission", {
      idempotencyKey: "rev-insp",
      submissionId: "sub-k-insp",
      baseVersion: 1,
      values: { ...checklist("Stair 2 blocked by drywall carts"), corrective: [{ _id: "c3", issue: "Re-tag scaffold at grid C", owner: "emp-eli", due: "2026-11-06", status: "open" }] },
      signatures: [],
      attachments: [],
      reason: "Added the scaffold tag",
    });
    expect((await actionsSeenBy("sam")).filter((a) => a.id.startsWith("sub-k-insp.")).map((a) => `${a.id}:${a.status}`)).toEqual(["sub-k-insp.c1:closed", "sub-k-insp.c2:closed", "sub-k-insp.c3:open"]);
  });
});

describe("project activity", () => {
  it("anyone on a project sees who filed its talks and reports, and only on their projects", async () => {
    const seen = (who: Who) =>
      as(who, async () => (await db.query<{ id: string; project_id: string }>(`select id, project_id from public.project_activity('2026-01-01')`)).rows);
    const ezra = await seen("ezra");
    expect(ezra.map((r) => r.id)).toContain("sub-k-eli-1"); // Eli's talk on P1, which Ezra can't open in Records
    expect(ezra.every((r) => r.project_id === "prj-1")).toBe(true);
    expect((await seen("owen")).map((r) => r.id)).toEqual(["sub-k-gail-1"]);
    expect(await as(null, async () => (await db.query(`select * from public.project_activity('2026-01-01')`)).rows)).toEqual([]);
  });
});
