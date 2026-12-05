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
    expect(r.version).toBe(3);
    const s = await db.query<{ status: string }>(`select status from public.submissions where id = 'sub-k-ezra-1'`);
    expect(s.rows[0].status).toBe("complete");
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
