import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TEMPLATES, getTemplate } from "@/lib/forms/templates";
import {
  actionTitle,
  awaitingApprovalOnly,
  recordState,
  completionStatus,
  slotApprovers,
  syncActions,
  computeValue,
  diffValues,
  dropRemovedCrew,
  signerError,
  syncActionRows,
  validateField,
  voidRemovedCrew,
  initialValues,
  invalidateSignatures,
  isVisible,
  progress,
  pruneHidden,
  slotsNeedingSignature,
  summarize,
  validate,
} from "@/lib/forms/engine";
import type { ComputedField, Field } from "@/lib/forms/schema";
import type { Signature } from "@/lib/data/types";

const sig = (slot: string, valid = true): Signature => ({
  id: `s-${slot}-${Math.random()}`,
  slot,
  signerId: "e1",
  signerName: "Test Signer",
  signerRole: "Foreman",
  signedAt: "2026-11-02T15:00:00Z",
  strokes: [{ points: [[0, 0, 0], [10, 10, 16]] }],
  width: 300,
  height: 120,
  valid,
});

// A runtime schema for templates. Templates are data, so we check them like data.
const option = z.object({ value: z.string(), label: z.string() });
const fieldSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    type: z.enum(["text", "textarea", "number", "date", "time", "datetime", "select", "radio", "multiselect", "yesno", "checklist", "table", "personnel", "photos", "files", "topic", "info", "computed"]),
    label: z.string().min(2),
    required: z.boolean().optional(),
    options: z.array(option).optional(),
  })
  .passthrough();
const templateSchema = z.object({
  id: z.string(),
  version: z.number().int().positive(),
  code: z.string().min(2).max(4),
  name: z.string(),
  sections: z.array(z.object({ id: z.string(), title: z.string(), fields: z.array(fieldSchema).min(1) })).min(1),
  signatures: z.array(z.object({ id: z.string(), label: z.string(), covers: z.union([z.literal("all"), z.array(z.string())]) })).min(1),
});

describe("templates", () => {
  it("ships the eleven required forms", () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual([
      "Daily Report",
      "Toolbox Talk",
      "Site Safety Inspection",
      "Job Hazard Analysis",
      "Pre Task Plan",
      "Crane Lift / Pick Plan",
      "Hot Work Permit",
      "Lockout/Tagout",
      "Jobsite Orientation",
      "Incident / Accident Report",
      "Near Miss Report",
    ]);
  });

  it.each(TEMPLATES.map((t) => [t.id, t] as const))("%s is a valid template", (_id, template) => {
    templateSchema.parse(template);
    const ids = template.sections.flatMap((s) => s.fields.map((f) => f.id));
    expect(new Set(ids).size, "field ids are unique").toBe(ids.length);
    const sectionIds = new Set(template.sections.map((s) => s.id));
    for (const slot of template.signatures) {
      if (slot.covers !== "all") for (const s of slot.covers) expect(sectionIds.has(s), `${slot.id} covers ${s}`).toBe(true);
    }
    for (const f of template.sections.flatMap((s) => s.fields)) {
      if (f.showIf) expect(ids, `${f.id} depends on ${f.showIf.field}`).toContain(f.showIf.field);
      if (["select", "radio", "multiselect"].includes(f.type)) expect((f as { options: unknown[] }).options.length).toBeGreaterThan(1);
    }
    expect(template.signatures.some((s) => s.required)).toBe(true);
  });
});

describe("conditional fields", () => {
  const dr = getTemplate("daily-report");
  const delayNotes = dr.sections.flatMap((s) => s.fields).find((f) => f.id === "delay_notes") as Field;

  it("shows delay details only when there were delays", () => {
    expect(isVisible(delayNotes, { had_delays: false })).toBe(false);
    expect(isVisible(delayNotes, { had_delays: true })).toBe(true);
  });

  it("does not require hidden fields, and prunes them on submit", () => {
    const base = { report_date: "2026-12-04", crew: ["e1"], crew_hours: 8, work_performed: "Poured footings", had_delays: false, toolbox_held: true, incidents: false };
    expect(validate(dr, base, [sig("submitter")]).valid).toBe(true);
    const withDelay = { ...base, had_delays: true };
    const r = validate(dr, withDelay, [sig("submitter")]);
    expect(r.valid).toBe(false);
    expect(Object.keys(r.fieldErrors).sort()).toEqual(["delay_causes", "delay_notes"]);
    expect(pruneHidden(dr, { ...base, delay_notes: "left over" })).not.toHaveProperty("delay_notes");
  });
});

describe("validation", () => {
  it("requires the submitter's signature", () => {
    const nm = getTemplate("near-miss");
    const values = { occurred_at: "2026-11-03T09:10", location: "L2 east", category: "fall", description: "Bucket fell", potential: "serious" };
    const r = validate(nm, values, []);
    expect(r.signatureErrors).toEqual({ reporter: "Signature required" });
    expect(r.firstErrorId).toBe("sig-reporter");
    expect(validate(nm, values, [sig("reporter")]).valid).toBe(true);
    expect(validate(nm, values, [sig("reporter", false)]).valid).toBe(false);
  });

  it("needs a note on every checklist item marked at risk", () => {
    const ssi = getTemplate("site-inspection");
    const v = { fall_items: { edges: { r: "fail" } } };
    expect(validate(ssi, v).fieldErrors.fall_items).toBe("Add a note for each item at risk");
    expect(validate(ssi, { fall_items: { edges: { r: "fail", note: "Rail missing at grid C4" } } }).fieldErrors.fall_items).not.toBe("Add a note for each item at risk");
  });

  it("checks required table cells and minimum rows", () => {
    const jha = getTemplate("jha");
    expect(validate(jha, { steps: [] }).fieldErrors.steps).toBe("Required");
    expect(validate(jha, { steps: [{ _id: "a", step: "Lift", hazards: "", controls: "Tag lines" }] }).fieldErrors.steps).toBe(
      "Fill in “Hazards” on every row",
    );
  });

  it("enforces number ranges", () => {
    const dr = getTemplate("daily-report");
    expect(validate(dr, { crew_hours: 20 }).fieldErrors.crew_hours).toBe("Must be 16 or less");
  });

  it("reports progress across required fields and signatures", () => {
    const nm = getTemplate("near-miss");
    expect(progress(nm, {}, []).done).toBe(0);
    const p = progress(nm, { occurred_at: "2026-11-03T09:10", location: "Dock" }, []);
    expect(p.done).toBe(2);
    expect(p.total).toBe(6);
  });
});

describe("computed fields", () => {
  const clp = getTemplate("crane-lift");
  const field = (id: string) => clp.sections.flatMap((s) => s.fields).find((f) => f.id === id) as ComputedField;

  it("sums the pick weight and works out capacity used", () => {
    const v = { load_weight: 8200, rigging_weight: 450, chart_capacity: 10000 };
    expect(computeValue(clp, field("total_weight"), v)).toBe(8650);
    expect(computeValue(clp, field("capacity_used"), v)).toBe(86.5);
  });

  it("returns null rather than dividing by zero", () => {
    expect(computeValue(clp, field("capacity_used"), { load_weight: 100, chart_capacity: 0 })).toBeNull();
  });

  it("scores an inspection from its checklists", () => {
    const ssi = getTemplate("site-inspection");
    const score = ssi.sections.flatMap((s) => s.fields).find((f) => f.id === "score") as ComputedField;
    const v = { ppe_items: { hard_hats: { r: "pass" }, eyes: { r: "pass" }, hi_vis: { r: "fail", note: "x" }, hearing: { r: "na" } } };
    expect(computeValue(ssi, score, v)).toBe(66.7);
  });
});

describe("initial values", () => {
  it("prefills the crew from project personnel and adds starter rows", () => {
    const dr = initialValues(getTemplate("daily-report"), { assignedPersonnel: ["a", "b"], now: new Date(2026, 10, 3, 7, 5) });
    expect(dr.crew).toEqual(["a", "b"]);
    const jha = initialValues(getTemplate("jha"), { assignedPersonnel: [], now: new Date() });
    expect((jha.steps as unknown[]).length).toBe(1);
    const nm = initialValues(getTemplate("near-miss"), { assignedPersonnel: [], now: new Date(2026, 10, 3, 7, 5) });
    expect(nm.occurred_at).toBe("2026-11-03T07:05");
  });
});

describe("revisions", () => {
  const tt = getTemplate("toolbox-talk");
  const lookups = { employeeName: (id: string) => ({ e1: "Marcus Reyes", e2: "Ana Lopez", e3: "Dev Patel" })[id] ?? id, topicTitle: (id: string) => id };

  it("diffs fields in plain language", () => {
    const before = { topic: "ladders", duration: 10, attendees: ["e1", "e2"] };
    const after = { topic: "ladders", duration: 15, attendees: ["e1", "e3"] };
    const changes = diffValues(tt, before, after, lookups);
    expect(changes).toEqual([
      { fieldId: "duration", label: "Length of talk", section: "Topic", before: "10 min", after: "15 min" },
      { fieldId: "attendees", label: "Attendees", section: "Attendance", before: "Marcus Reyes, Ana Lopez", after: "Added Dev Patel; removed Ana Lopez" },
    ]);
  });

  it("diffs checklist items and table rows individually", () => {
    const ssi = getTemplate("site-inspection");
    const c = diffValues(ssi, { fall_items: { edges: { r: "pass" } } }, { fall_items: { edges: { r: "fail", note: "Rail down" } } });
    expect(c[0]).toMatchObject({ label: "Guardrails or covers at open edges over 6 ft", before: "Safe", after: "At risk (“Rail down”)" });
    const jha = getTemplate("jha");
    const t = diffValues(
      jha,
      { steps: [{ _id: "a", step: "Lift", hazards: "Swing", controls: "Tag lines", risk: "low" }] },
      { steps: [{ _id: "a", step: "Lift", hazards: "Swing", controls: "Tag lines", risk: "high" }] },
    );
    expect(t).toEqual([{ fieldId: "steps.a.risk", label: "Job steps, row 1 · Risk", section: "Steps, hazards, controls", before: "Low", after: "High" }]);
  });

  it("voids only the signatures that attest to the changed sections", () => {
    const sigs = [sig("presenter"), sig("crew"), sig("crew")];
    // Attendance changed: the presenter attests to everything, crew only to the topic.
    const attendance = diffValues(tt, { attendees: ["e1"] }, { attendees: ["e1", "e2"] }, lookups);
    const a = invalidateSignatures(tt, attendance, sigs, "e9", "2026-11-04T10:00:00Z");
    expect(a.voided.map((s) => s.slot)).toEqual(["presenter"]);
    expect(completionStatus(tt, a.signatures)).toBe("needs_signatures");
    expect(slotsNeedingSignature(tt, a.signatures).map((s) => s.id)).toEqual(["presenter"]);

    // Topic changed: every signature is void.
    const topic = diffValues(tt, { topic: "ladders" }, { topic: "silica" }, lookups);
    const b = invalidateSignatures(tt, topic, sigs, "e9", "2026-11-04T10:00:00Z");
    expect(b.voided).toHaveLength(3);
    expect(b.signatures.every((s) => !s.valid && s.invalidatedBy === "e9")).toBe(true);
  });

  it("keeps signatures when nothing they cover changed", () => {
    const sigs = [sig("presenter"), sig("crew")];
    expect(invalidateSignatures(tt, [], sigs, "e9", "now").voided).toHaveLength(0);
    expect(completionStatus(tt, sigs)).toBe("complete");
  });
});

describe("summaries", () => {
  it("builds a one-line summary for lists", () => {
    const clp = getTemplate("crane-lift");
    expect(summarize(clp, { load_desc: "RTU-2", load_weight: 7600, rigging_weight: 400, chart_capacity: 9800 })).toBe("RTU-2 · 81.6% capacity used");
    const dr = getTemplate("daily-report");
    expect(summarize(dr, { crew: ["a", "b", "c"], work_performed: "Formed and poured grade beams on grid lines 1–4" })).toBe(
      "3 people · Formed and poured grade beams on grid lines 1–4",
    );
  });
});

describe("field rules added after review", () => {
  const sigFor = (slot: string, signerId: string) => ({
    id: `s-${slot}-${signerId}`, slot, signerId, signerName: signerId, signerRole: "", signedAt: "2026-12-04T15:00:00Z", strokes: [], width: 600, height: 200, valid: true,
  });

  it("needs every ticked attendee except the presenter to sign a toolbox talk", () => {
    const tt = getTemplate("toolbox-talk");
    const values = { topic: "t1", attendees: ["me", "a", "b"] };
    const one = validate(tt, values, [sigFor("presenter", "me"), sigFor("crew", "a")], { submitterId: "me" });
    expect(one.signatureErrors.crew).toMatch(/1 of 2 crew/);
    const all = validate(tt, values, [sigFor("presenter", "me"), sigFor("crew", "a"), sigFor("crew", "b")], { submitterId: "me" });
    expect(all.valid).toBe(true);
  });

  it("requires every checklist item and counts progress per item", () => {
    const ssi = getTemplate("site-inspection");
    const r = validate(ssi, {}, []);
    expect(r.valid).toBe(false);
    expect(Object.values(r.fieldErrors).some((e) => /Answer every item/.test(e))).toBe(true);
    const before = progress(ssi, {}, []);
    const after = progress(ssi, { fall_items: { edges: { r: "pass" } } }, []);
    expect(after.done).toBe(before.done + 1);
    expect(before.total).toBeGreaterThan(25);
  });
});


describe("signature integrity and safety rules", () => {
  const sigFor = (slot: string, signerId: string | null, name = signerId ?? "Visitor") => ({
    id: `s-${slot}-${signerId}`, slot, signerId, signerName: name, signerRole: "", signedAt: "2026-12-04T15:00:00Z", strokes: [], width: 600, height: 200, valid: true,
  });

  it("only the person who filed the form signs its submitter slot", () => {
    const tt = getTemplate("toolbox-talk");
    const values = { topic: "t1", attendees: ["dana", "a"] };
    // An admin revising Dana's talk can't sign Dana's slot, as Dana or as themselves.
    expect(signerError(tt, sigFor("presenter", "admin"), { submittedBy: "dana", actorId: "admin", values })).toMatch(/Only the person who filed/);
    expect(signerError(tt, sigFor("presenter", "dana"), { submittedBy: "dana", actorId: "admin", values })).toMatch(/Only the person who filed/);
    expect(signerError(tt, sigFor("presenter", "dana"), { submittedBy: "dana", actorId: "dana", values })).toBeNull();
  });

  it("crew slots take attendees or named visitors, nobody else", () => {
    const tt = getTemplate("toolbox-talk");
    const ctx = { submittedBy: "me", actorId: "me", values: { topic: "t1", attendees: ["me", "a"] } };
    expect(signerError(tt, sigFor("crew", "a"), ctx)).toBeNull();
    expect(signerError(tt, sigFor("crew", null, "Visiting inspector"), ctx)).toBeNull();
    expect(signerError(tt, sigFor("crew", "b", "Ben Ochoa"), ctx)).toMatch(/Ben Ochoa isn’t on the attendee list/);
  });

  it("unticking an attendee drops their sign-in from a draft and voids it on a record", () => {
    const tt = getTemplate("toolbox-talk");
    const sigs = [sigFor("presenter", "me"), sigFor("crew", "a"), sigFor("crew", "b"), sigFor("crew", null, "Visitor")];
    const values = { topic: "t1", attendees: ["me", "a"] };
    expect(dropRemovedCrew(tt, values, sigs).map((s) => s.signerId)).toEqual(["me", "a", null]);
    const r = voidRemovedCrew(tt, values, sigs, "admin", "2026-12-05T10:00:00Z");
    expect(r.voided.map((s) => s.signerId)).toEqual(["b"]);
    expect(r.voided[0].invalidatedReason).toBe("Removed from the attendee list");
    // 1 of 1 remaining attendee signed: valid. The count can never read "5 of 4".
    expect(validate(tt, values, dropRemovedCrew(tt, values, sigs), { submitterId: "me" }).valid).toBe(true);
  });

  it("refuses a lift over chart capacity and asks for the PM above 75 %", () => {
    const cl = getTemplate("crane-lift");
    const base = { load_weight: 7000, rigging_weight: 500, chart_capacity: 12000 };
    expect(validate(cl, base, []).fieldErrors.capacity_used).toBeUndefined();
    expect(validate(cl, base, []).signatureErrors.pm).toBeUndefined();
    const critical = { ...base, chart_capacity: 9000 }; // 83 %
    // The PM's sign-off is an approval: it never blocks filing, the record waits on the PM.
    expect(validate(cl, critical, []).signatureErrors.pm).toBeUndefined();
    expect(slotsNeedingSignature(cl, [sigFor("supervisor", "s"), sigFor("operator", null), sigFor("rigger", null)], critical).map((x) => x.id)).toEqual(["pm"]);
    expect(completionStatus(cl, [sigFor("supervisor", "s"), sigFor("operator", null), sigFor("rigger", null)], critical)).toBe("needs_signatures");
    expect(completionStatus(cl, [sigFor("supervisor", "s"), sigFor("operator", null), sigFor("rigger", null), sigFor("pm", "p")], critical)).toBe("complete");
    const over = { ...base, chart_capacity: 7000 }; // 107 %
    expect(validate(cl, over, []).fieldErrors.capacity_used).toMatch(/Over the crane’s chart capacity/);
  });

  it("gives every item at risk its own corrective action with an owner and a due date", () => {
    const ssi = getTemplate("site-inspection");
    let values: Record<string, unknown> = syncActionRows(ssi, { fall_items: { edges: { r: "fail", note: "Rail missing at grid C4" } } });
    const rows = values.corrective as { _item: string; issue: string; status: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ _item: "fall_items.edges", status: "open" });
    expect(rows[0].issue).toMatch(/Rail missing at grid C4/);
    expect(validate(ssi, values, []).fieldErrors.corrective).toMatch(/Fill in “Assigned to” on every row/);
    // Deleting the row leaves the item uncovered.
    expect(validate(ssi, { ...values, corrective: [] }, []).fieldErrors.corrective).toMatch(/1 item at risk has no corrective action/);
    // Back to safe: the untouched auto row goes away.
    values = syncActionRows(ssi, { ...values, fall_items: { edges: { r: "pass" } } });
    expect(values.corrective).toEqual([]);
  });

  it("rejects a report date in the future", () => {
    const dr = getTemplate("daily-report");
    const f = dr.sections.flatMap((s) => s.fields).find((x) => x.id === "report_date")!;
    expect(validateField(f, "2999-01-01")).toBe("Can’t be in the future");
    expect(validateField(f, "2020-01-01")).toBeNull();
  });
});

describe("approval slots", () => {
  const jha = getTemplate("jha");
  const project = { superintendentId: "dana", pmId: "tom" };
  const approval = (signerId: string | null) => ({ ...sig("supervisor"), signerId });
  const ctx = (actorId: string, submittedBy = "marcus") => ({ submittedBy, actorId, values: {}, project });

  it("resolve to the project's superintendent or PM, never the person who filed", () => {
    const slot = jha.signatures.find((s) => s.id === "supervisor")!;
    expect(slotApprovers(slot, project, "marcus")).toEqual(["dana", "tom"]);
    expect(slotApprovers(slot, project, "dana")).toEqual(["tom"]);
    const pm = getTemplate("crane-lift").signatures.find((s) => s.id === "pm")!;
    expect(slotApprovers(pm, project, "dana")).toEqual(["tom"]);
    expect(slotApprovers(pm, project, "tom")).toEqual([]);
  });

  it("refuse the filer, anyone else, a typed name, and a signature collected on someone else's sign-in", () => {
    expect(signerError(jha, approval("marcus"), ctx("marcus"))).toMatch(/can’t approve a form you filed/);
    expect(signerError(jha, approval("luis"), ctx("luis"))).toMatch(/superintendent or PM/);
    expect(signerError(jha, approval(null), ctx("marcus"))).toMatch(/superintendent or PM/);
    expect(signerError(jha, approval("dana"), ctx("marcus"))).toMatch(/from their own sign-in/);
    expect(signerError(jha, approval("dana"), ctx("dana"))).toBeNull();
    expect(signerError(jha, approval("dana"), { ...ctx("dana"), project: undefined })).toMatch(/superintendent or PM/);
  });

  it("never block filing; the record reads as waiting on the approver", () => {
    const values = { task: "x", ppe: ["hard_hat"], crew: ["marcus", "ben"], steps: [{ _id: "a", step: "s", hazards: "h", controls: "c", risk: "low" }] };
    const sigs = [{ ...sig("preparer"), signerId: "marcus" }, { ...sig("crew"), signerId: "ben" }];
    expect(validate(jha, values, sigs, { submitterId: "marcus" }).signatureErrors.supervisor).toBeUndefined();
    expect(completionStatus(jha, sigs, values)).toBe("needs_signatures");
    expect(awaitingApprovalOnly(jha, sigs, values)).toBe(true);
  });
});

describe("corrective actions as records", () => {
  const ssi = getTemplate("site-inspection");
  const base = {
    id: "sub-1",
    templateId: "site-inspection",
    formDate: "2026-12-02",
    projectId: "p",
    divisionId: "d",
    submittedBy: "dana",
    submittedByName: "Dana Whitfield",
    submittedAt: "2026-12-02T17:00:00Z",
    context: { project: { number: "25-114", name: "Clinic" } } as never,
    attachments: [{ id: "ph1", fieldId: "fall_items.edges", kind: "photo" as const, name: "a.jpg", mimeType: "image/jpeg", size: 1, takenAt: "" }],
    values: {
      fall_items: { edges: { r: "fail", note: "Rail missing at C4", photos: ["ph1"] } },
      corrective: [
        { _id: "c1", _item: "fall_items.edges", issue: "Rail at C4", owner: "marcus", due: "2026-12-03", status: "open" },
        { _id: "c2", issue: "Tag the extinguisher", owner: "ben", due: "2026-12-02", status: "fixed" },
      ],
    },
  };

  it("come from the table: open rows open, fixed rows closed, with the inspector's note and photo", () => {
    const { upsert, remove } = syncActions(ssi, base, [], "t0");
    expect(remove).toEqual([]);
    expect(upsert.map((a) => [a.id, a.status, a.ownerId])).toEqual([
      ["sub-1.c1", "open", "marcus"],
      ["sub-1.c2", "closed", "ben"],
    ]);
    expect(upsert[0].note).toBe("Rail missing at C4");
    expect(upsert[0].photos.map((p) => p.id)).toEqual(["ph1"]);
    expect(upsert[1].closeNote).toBe("Fixed on the spot");
  });

  it("follow later edits while open, stay put once closed, and go when their row is removed", () => {
    const first = syncActions(ssi, base, [], "t0").upsert;
    const closed = first.map((a) => (a.id === "sub-1.c1" ? { ...a, status: "closed" as const, closedAt: "t1", closeNote: "Rail installed" } : a));
    const edited = { ...base, values: { ...base.values, corrective: [{ ...base.values.corrective[0], owner: "ben" }, { _id: "c3", issue: "New", owner: "ben", due: "2026-12-05", status: "open" }] } };
    const next = syncActions(ssi, edited, closed, "t2");
    expect(next.upsert.map((a) => a.id)).toEqual(["sub-1.c3"]); // c1 is closed: untouched
    const reopened = syncActions(ssi, edited, first, "t2");
    expect(reopened.upsert.find((a) => a.id === "sub-1.c1")!.ownerId).toBe("ben");
    expect(syncActions(ssi, { ...base, values: { ...base.values, corrective: [] } }, first, "t3").remove).toEqual(["sub-1.c1"]);
  });
});

describe("named signers and visitors", () => {
  const crane = getTemplate("crane-lift");
  const tt = getTemplate("toolbox-talk");
  const roster = [
    { id: "marcus", name: "Marcus Reyes" },
    { id: "dana", name: "Dana Whitfield" },
    { id: "tom", name: "Tom Brennan" },
    { id: "cody", name: "Cody Hart" },
  ];
  const project = { superintendentId: "dana", pmId: "tom" };
  const values = { operator: "Wade Lusk", signal: "Cody Hart" };
  const ctx = (v: Record<string, unknown> = values) => ({ submittedBy: "marcus", actorId: "marcus", values: v, project, roster });
  const as = (slot: string, signerId: string | null, signerName: string) => ({ ...sig(slot), signerId, signerName });

  it("sign the crane operator and rigger slots as the people the plan names, and nobody else", () => {
    // Wade Lusk is the rental company's operator, not on the roster: he signs by that exact name.
    expect(signerError(crane, as("operator", null, "Wade  lusk"), ctx())).toBeNull();
    expect(signerError(crane, as("operator", null, "Someone Else"), ctx())).toMatch(/signed by Wade Lusk, the person named/);
    // Cody Hart is on the roster: he signs as his roster entry, not as a typed name.
    expect(signerError(crane, as("rigger", "cody", "Cody Hart"), ctx())).toBeNull();
    expect(signerError(crane, as("rigger", null, "Cody Hart"), ctx())).toMatch(/signed by Cody Hart/);
    expect(signerError(crane, as("rigger", "tom", "Cody Hart"), ctx())).toMatch(/approves this project’s forms/);
  });

  it("never let the filer or the project's approvers fill a field slot", () => {
    expect(signerError(crane, as("operator", "marcus", "Marcus Reyes"), ctx({ ...values, operator: "Marcus Reyes" }))).toMatch(/filed this form and can’t also sign/);
    expect(signerError(crane, as("rigger", "tom", "Tom Brennan"), ctx({ ...values, signal: "Tom Brennan" }))).toMatch(/approves this project’s forms/);
    expect(signerError(crane, as("operator", null, "Wade Lusk"), ctx({ ...values, operator: "" }))).toMatch(/Fill in “Operator”/);
  });

  it("refuse a visitor name that belongs to someone on the roster", () => {
    const tctx = { submittedBy: "marcus", actorId: "marcus", values: { attendees: ["cody"] }, project, roster };
    expect(signerError(tt, as("crew", null, "dana whitfield"), tctx)).toMatch(/Dana Whitfield|dana whitfield/);
    expect(signerError(tt, as("crew", null, "Visiting inspector"), tctx)).toBeNull();
  });

  it("give one status word to the app, the PDF and the CSVs, and short action titles", () => {
    const jha = getTemplate("jha");
    const values = { crew: ["marcus", "ben"] };
    const signed = [{ ...sig("preparer"), signerId: "marcus" }, { ...sig("crew"), signerId: "ben" }];
    expect(recordState(jha, { status: "needs_signatures", signatures: signed, values })).toBe("awaiting_approval");
    expect(recordState(jha, { status: "needs_signatures", signatures: [], values })).toBe("needs_signatures");
    expect(actionTitle({ issue: "Floor holes covered, secured and marked: Plywood cover lifted", note: "Plywood cover lifted" })).toBe("Floor holes covered, secured and marked");
    expect(actionTitle({ issue: "Clear stair 2", note: "Carts on the landing" })).toBe("Clear stair 2");
  });
});
