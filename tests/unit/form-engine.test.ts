import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TEMPLATES, getTemplate } from "@/lib/forms/templates";
import {
  completionStatus,
  computeValue,
  diffValues,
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
      "Fill in hazards on every row",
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

