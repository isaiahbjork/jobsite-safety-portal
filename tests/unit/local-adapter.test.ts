// The in-browser backend enforces the same approval and corrective-action rules as the SQL functions
// (supabase/tests/rls.test.ts). Runs the real LocalAdapter on fake-indexeddb with the seeded company.

import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import { LocalAdapter } from "@/lib/data/local/local-adapter";
import type { ActionClosePayload, SignaturePayload, SubmissionPayload } from "@/lib/data/adapter";
import type { Signature } from "@/lib/data/types";
import { RejectedError, type OutboxItem } from "@/lib/sync/engine";
import { getTemplate } from "@/lib/forms/templates";

const MARCUS = "emp-marcus-reyes"; // foreman on 25-114 (superintendent Dana, PM Tom)
const DANA = "emp-dana-whitfield";
const TOM = "emp-tom-brennan";
const LUIS = "emp-luis-ortega";
const BEN = "emp-ben-ochoa";
const P = "prj-25-114";

const db = new LocalAdapter({ ping: async () => {}, latencyMs: 0, today: () => new Date(2026, 11, 4) });
const noMedia = { get: async () => null };
let n = 0;

function sig(slot: string, signerId: string | null, name = signerId ?? "Visitor"): Signature {
  return { id: `sg-${slot}-${++n}`, slot, signerId, signerName: name, signerRole: "", signedAt: new Date().toISOString(), strokes: [], width: 600, height: 400, method: "typed", valid: true };
}

function item<P>(kind: OutboxItem["kind"], payload: P, key = `k-${++n}`): OutboxItem<P> {
  return { id: key, idempotencyKey: key, kind, refId: key, label: "", projectId: P, createdAt: 0, status: "pending", attempts: 0, nextAttemptAt: 0, lastAttemptAt: null, lastError: null, rejected: false, syncedAt: null, serverId: null, duplicate: false, payload };
}

function submission(templateId: string, by: string, values: Record<string, unknown>, signatures: Signature[], key = `s-${++n}`): OutboxItem<SubmissionPayload> {
  return item("submission", {
    mediaIds: [],
    submission: {
      id: `sub-${key}`,
      idempotencyKey: key,
      templateId,
      templateVersion: 1,
      projectId: P,
      divisionId: "div-hc",
      submittedBy: by,
      submittedByName: by,
      formDate: "2026-12-04",
      startedAt: new Date().toISOString(),
      values,
      signatures,
      attachments: [],
      context: { employee: { id: by, name: by, number: "", title: "" }, project: { id: P, number: "25-114", name: "", address: "", divisionId: "div-hc", superintendent: "", pm: "" }, startedAt: "", gps: null, weather: null },
    },
  }, key);
}

const jhaValues = { task: "Set door frames L3", ppe: ["hard_hat"], crew: [MARCUS, BEN], steps: [{ _id: "s1", step: "Unload frames", hazards: "Pinch points", controls: "Two-person lift, gloves", risk: "medium" }] };
const rejection = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(RejectedError);
    return (e as Error).message;
  }
  throw new Error("expected a rejection");
};

beforeAll(async () => {
  await db.signInAs(MARCUS);
}, 60_000);

describe("approval slots in the local backend", () => {
  let jhaId = "";

  it("refuses the filer as approver, and an approval signed on someone else's sign-in", async () => {
    expect(await rejection(db.push(submission("jha", MARCUS, jhaValues, [sig("preparer", MARCUS), sig("crew", BEN), sig("supervisor", MARCUS)]), noMedia))).toMatch(/can’t approve a form you filed/);
    expect(await rejection(db.push(submission("jha", MARCUS, jhaValues, [sig("preparer", MARCUS), sig("crew", BEN), sig("supervisor", DANA)]), noMedia))).toMatch(/from their own sign-in/);
    expect(await rejection(db.push(submission("jha", MARCUS, jhaValues, [sig("preparer", MARCUS), sig("crew", BEN), sig("supervisor", null, "Some Visitor")]), noMedia))).toMatch(/superintendent or PM/);
  });

  it("files without the approval, which then waits on the superintendent or PM", async () => {
    const r = await db.push(submission("jha", MARCUS, jhaValues, [sig("preparer", MARCUS), sig("crew", BEN)]), noMedia);
    jhaId = r.serverId;
    expect((await db.getSubmission(jhaId))!.status).toBe("needs_signatures");

    await db.signInAs(DANA);
    const approve = (who: string) => item<SignaturePayload>("signature", { submissionId: jhaId, signatures: [sig("supervisor", who)], signedBy: who, signedByName: who });
    await db.push(approve(DANA), noMedia);
    const s = (await db.getSubmission(jhaId))!;
    expect(s.status).toBe("complete");
    expect((await db.listVersions(jhaId)).at(-1)!.reason).toBe("Approved (Supervisor approval)");

    await db.signInAs(TOM);
    expect(await rejection(db.push(approve(TOM), noMedia))).toMatch(/already signed/);
  });
});

describe("corrective actions in the local backend", () => {
  // Every item answered safe, except one walkway at risk.
  const answers = Object.fromEntries(
    getTemplate("site-inspection").sections.flatMap((s) => s.fields).filter((f) => f.type === "checklist").map((f) => [f.id, Object.fromEntries((f.type === "checklist" ? f.items : []).map((i) => [i.id, { r: "pass" }]))]),
  );
  const values = {
    ...answers,
    housekeeping_items: { ...answers.housekeeping_items, walkways: { r: "fail", note: "Stair 2 blocked by carts" } },
    corrective: [{ _id: "c1", _item: "housekeeping_items.walkways", issue: "Clear stair 2", owner: MARCUS, due: "2026-12-05", status: "open" }],
  };
  let subId = "";

  it("filing an inspection creates the action; the assignee sees it without Records", async () => {
    await db.signInAs(DANA);
    subId = (await db.push(submission("site-inspection", DANA, values, [sig("inspector", DANA)]), noMedia)).serverId;
    await db.signInAs(MARCUS);
    const mine = await db.listActions({ submissionIds: [subId] });
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ status: "open", ownerId: MARCUS, note: "Stair 2 blocked by carts", projectNumber: "25-114" });
    expect(await db.getSubmission(subId)).toBeNull(); // the foreman has no Records tile
  });

  it("only the assignee or the job's supervisors close it; closing never touches the inspection", async () => {
    const before = (await (async () => (await db.signInAs(DANA), db.getSubmission(subId)))())!;
    const close = (note: string) => item<ActionClosePayload>("action", { actionId: `${subId}.c1`, submissionId: subId, note, photos: [], mediaIds: [], closedBy: "", closedByName: "" });

    await db.signInAs(LUIS);
    expect(await rejection(db.push(close("Done"), noMedia))).toMatch(/not found/);

    await db.signInAs(MARCUS);
    expect(await rejection(db.push(close("  "), noMedia))).toMatch(/Say what was done/);
    await db.push(close("Carts moved to the laydown room"), noMedia);
    const [a] = await db.listActions({ submissionIds: [subId] });
    expect(a).toMatchObject({ status: "closed", closedBy: MARCUS, closeNote: "Carts moved to the laydown room" });
    expect(await rejection(db.push(close("Again"), noMedia))).toMatch(/closed this action already/);

    await db.signInAs(DANA);
    const after = (await db.getSubmission(subId))!;
    expect({ v: after.version, s: after.signatures }).toEqual({ v: before.version, s: before.signatures });
  });
});

describe("project activity", () => {
  it("an employee sees the toolbox talks on his own jobs, which Records would hide from him", async () => {
    await db.signInAs(LUIS);
    const rows = await db.projectActivity("2026-11-01");
    expect(rows.some((r) => r.templateId === "toolbox-talk" && r.projectId === P && r.submittedBy !== LUIS)).toBe(true);
    const visible = new Set(rows.map((r) => r.projectId));
    expect([...visible].sort()).toEqual(["prj-25-097", "prj-25-114"]);
  });
});
