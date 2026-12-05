// The form engine: pure functions over a template and its values. No React, no storage,
// so the same code validates in the browser, in tests and (ported) in a database function.

import type { CompletionStatus, FieldChange, FormValues, Signature } from "../data/types";
import type {
  ChecklistAnswer,
  ChecklistField,
  ComputedField,
  Condition,
  Field,
  FormTemplate,
  Section,
  SignatureSlot,
  TableRow,
} from "./schema";

export interface Lookups {
  employeeName: (id: string) => string;
  topicTitle: (id: string) => string;
  attachmentName?: (id: string) => string;
}

export const DEFAULT_LOOKUPS: Lookups = {
  employeeName: (id) => id,
  topicTitle: (id) => id,
};

const CHECK_LABELS = { pass: "Safe", fail: "At risk", na: "N/A" };

export function checklistLabels(field: ChecklistField) {
  return field.labels ?? CHECK_LABELS;
}

/* ---------- visibility ---------- */

export function conditionMet(cond: Condition | undefined, values: FormValues): boolean {
  if (!cond) return true;
  const v = values[cond.field];
  if ("equals" in cond) return v === cond.equals;
  if ("in" in cond) return cond.in.includes(v as never);
  if ("truthy" in cond) return Array.isArray(v) ? v.length > 0 : Boolean(v);
  return true;
}

export function isVisible(field: Field, values: FormValues) {
  return conditionMet(field.showIf, values);
}

export function visibleFields(section: Section, values: FormValues) {
  return section.fields.filter((f) => isVisible(f, values));
}

export function eachField(template: FormTemplate): { field: Field; section: Section }[] {
  return template.sections.flatMap((section) => section.fields.map((field) => ({ field, section })));
}

export function findField(template: FormTemplate, id: string) {
  return eachField(template).find((x) => x.field.id === id);
}

/** Fields that hold a value the user enters (not info, not computed). */
export function isInputField(field: Field) {
  return field.type !== "info" && field.type !== "computed";
}

/* ---------- emptiness and computed values ---------- */

export function isEmpty(field: Field, value: unknown): boolean {
  if (value === undefined || value === null) return true;
  switch (field.type) {
    case "text":
    case "textarea":
    case "date":
    case "time":
    case "datetime":
    case "select":
    case "radio":
    case "topic":
      return String(value).trim() === "";
    case "number":
      return typeof value !== "number" || Number.isNaN(value);
    case "multiselect":
    case "personnel":
    case "photos":
    case "files":
      return !Array.isArray(value) || value.length === 0;
    case "table":
      return !Array.isArray(value) || value.length === 0;
    case "yesno":
      return typeof value !== "boolean";
    case "checklist":
      return Object.values((value as Record<string, ChecklistAnswer>) ?? {}).every((a) => !a?.r);
    default:
      return false;
  }
}

export function checklistStats(template: FormTemplate, values: FormValues) {
  let pass = 0,
    fail = 0,
    na = 0,
    total = 0;
  for (const { field } of eachField(template)) {
    if (field.type !== "checklist" || !isVisible(field, values)) continue;
    const answers = (values[field.id] as Record<string, ChecklistAnswer>) ?? {};
    for (const item of field.items) {
      total++;
      const r = answers[item.id]?.r;
      if (r === "pass") pass++;
      else if (r === "fail") fail++;
      else if (r === "na") na++;
    }
  }
  return { pass, fail, na, answered: pass + fail, total, unanswered: total - pass - fail - na };
}

function numberOf(template: FormTemplate, values: FormValues, id: string): number | null {
  if (id === "__checklist_pass") return checklistStats(template, values).pass;
  if (id === "__checklist_answered") return checklistStats(template, values).answered;
  const found = findField(template, id);
  if (found?.field.type === "computed") return computeValue(template, found.field, values);
  const v = values[id];
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

export function computeValue(template: FormTemplate, field: ComputedField, values: FormValues): number | null {
  const nums = field.of.map((id) => numberOf(template, values, id));
  if (field.op === "sum") {
    if (nums.every((n) => n === null)) return null;
    return nums.reduce<number>((acc, n) => acc + (n ?? 0), 0);
  }
  const [part, whole] = nums;
  if (part === null || whole === null || whole === 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

export function computedWarning(template: FormTemplate, field: ComputedField, values: FormValues) {
  const v = computeValue(template, field, values);
  return field.warnAbove !== undefined && v !== null && v > field.warnAbove;
}

/* ---------- validation ---------- */

export function validateField(field: Field, value: unknown): string | null {
  if (!isInputField(field)) return null;
  const empty = isEmpty(field, value);
  if (field.required && empty) {
    if (field.type === "checklist") return "Answer every item";
    if (field.type === "yesno") return "Choose yes or no";
    return "Required";
  }
  if (empty) return null;
  switch (field.type) {
    case "number": {
      const n = value as number;
      if (field.min !== undefined && n < field.min) return `Must be at least ${field.min}`;
      if (field.max !== undefined && n > field.max) return `Must be ${field.max} or less`;
      return null;
    }
    case "text":
    case "textarea":
      if (field.maxLength && String(value).length > field.maxLength) return `Keep it under ${field.maxLength} characters`;
      return null;
    case "personnel":
      if (field.minCount && (value as string[]).length < field.minCount) return `Select at least ${field.minCount}`;
      return null;
    case "photos":
    case "files":
      if ((value as string[]).length > field.max) return `Up to ${field.max}`;
      return null;
    case "checklist": {
      const answers = value as Record<string, ChecklistAnswer>;
      if (field.noteOnFail && field.items.some((i) => answers[i.id]?.r === "fail" && !answers[i.id]?.note?.trim()))
        return "Add a note for each item at risk";
      if (field.required && field.items.some((i) => !answers[i.id]?.r)) {
        const left = field.items.filter((i) => !answers[i.id]?.r).length;
        return `Answer every item (${left} left)`;
      }
      return null;
    }
    case "table": {
      const rows = value as TableRow[];
      if (field.minRows && rows.length < field.minRows) return `Add at least ${field.minRows}`;
      for (const row of rows)
        for (const col of field.columns)
          if (col.required && !String(row[col.id] ?? "").trim()) return `Fill in ${col.label.toLowerCase()} on every row`;
      return null;
    }
    default:
      return null;
  }
}

export interface ValidationResult {
  valid: boolean;
  fieldErrors: Record<string, string>;
  signatureErrors: Record<string, string>;
  firstErrorId: string | null;
}

export function validSignatures(signatures: Signature[], slotId: string) {
  return signatures.filter((s) => s.slot === slotId && s.valid);
}

/** Everyone ticked on the form's crew list, minus the person filling it in (they sign their own slot). */
export function crewToSign(template: FormTemplate, values: FormValues, submitterId?: string): string[] {
  for (const { field } of eachField(template))
    if (field.type === "personnel" && isVisible(field, values) && Array.isArray(values[field.id])) return (values[field.id] as string[]).filter((id) => id !== submitterId);
  return [];
}

export interface ValidateOptions {
  /** The person filling the form in. Crew slots need every other ticked attendee. */
  submitterId?: string;
}

export function validate(template: FormTemplate, values: FormValues, signatures: Signature[] = [], opts: ValidateOptions = {}): ValidationResult {
  const fieldErrors: Record<string, string> = {};
  let firstErrorId: string | null = null;
  for (const { field } of eachField(template)) {
    if (!isVisible(field, values)) continue;
    const err = validateField(field, values[field.id]);
    if (err) {
      fieldErrors[field.id] = err;
      firstErrorId ??= field.id;
    }
  }
  const signatureErrors: Record<string, string> = {};
  for (const slot of template.signatures) {
    const valid = validSignatures(signatures, slot.id);
    if (slot.required && slot.who === "crew") {
      const crew = crewToSign(template, values, opts.submitterId);
      const missing = crew.filter((id) => !valid.some((sg) => sg.signerId === id));
      if (missing.length || valid.length === 0) {
        signatureErrors[slot.id] = missing.length
          ? `${missing.length} of ${crew.length} crew haven’t signed. Collect their signatures or untick anyone who wasn’t there.`
          : "Signature required";
        firstErrorId ??= `sig-${slot.id}`;
      }
      continue;
    }
    if (slot.required && valid.length === 0) {
      signatureErrors[slot.id] = "Signature required";
      firstErrorId ??= `sig-${slot.id}`;
    }
  }
  return {
    valid: Object.keys(fieldErrors).length === 0 && Object.keys(signatureErrors).length === 0,
    fieldErrors,
    signatureErrors,
    firstErrorId,
  };
}

/** Per-section completion for the progress rail. */
export function sectionProgress(template: FormTemplate, values: FormValues) {
  return template.sections.map((section) => {
    const fields = visibleFields(section, values).filter(isInputField);
    const required = fields.filter((f) => f.required);
    // A checklist counts per item, so a 31-item inspection moves the bar item by item.
    const weight = (f: Field) => (f.type === "checklist" ? f.items.length : 1);
    const answered = (f: Field) => {
      if (f.type !== "checklist") return validateField(f, values[f.id]) ? 0 : 1;
      const a = (values[f.id] as Record<string, ChecklistAnswer>) ?? {};
      return f.items.filter((i) => a[i.id]?.r && !(f.noteOnFail && a[i.id]?.r === "fail" && !a[i.id]?.note?.trim())).length;
    };
    const total = required.reduce((n, f) => n + weight(f), 0);
    const done = required.reduce((n, f) => n + answered(f), 0);
    const touched = fields.some((f) => !isEmpty(f, values[f.id]));
    const complete = required.every((f) => !validateField(f, values[f.id]));
    return { id: section.id, title: section.title, done, total, complete, touched };
  });
}

export function progress(template: FormTemplate, values: FormValues, signatures: Signature[] = []) {
  const sections = sectionProgress(template, values);
  const fieldDone = sections.reduce((a, s) => a + s.done, 0);
  const fieldTotal = sections.reduce((a, s) => a + s.total, 0);
  const sigRequired = template.signatures.filter((s) => s.required);
  const sigDone = sigRequired.filter((s) => validSignatures(signatures, s.id).length > 0).length;
  const done = fieldDone + sigDone;
  const total = fieldTotal + sigRequired.length;
  return { done, total, ratio: total ? done / total : 1 };
}

/* ---------- initial values ---------- */

export function initialValues(template: FormTemplate, opts: { assignedPersonnel: string[]; now: Date }): FormValues {
  const values: FormValues = {};
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = opts.now;
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hhmm}`;
  for (const { field } of eachField(template)) {
    if (field.type === "personnel" && field.prefillAssigned) values[field.id] = [...opts.assignedPersonnel];
    if (field.type === "datetime" && field.required) values[field.id] = local;
    if (field.type === "date" && field.required) values[field.id] = local.slice(0, 10);
    if (field.type === "table" && field.minRows) values[field.id] = Array.from({ length: field.minRows }, () => ({ _id: rowId() }));
  }
  return values;
}

let rowCounter = 0;
export function rowId() {
  rowCounter = (rowCounter + 1) % 1e6;
  return `r${Date.now().toString(36)}${rowCounter.toString(36)}`;
}

/** Values of hidden fields are dropped on submit so the record only holds what applied. */
export function pruneHidden(template: FormTemplate, values: FormValues): FormValues {
  const out: FormValues = {};
  for (const { field } of eachField(template)) {
    if (!isInputField(field) || !isVisible(field, values)) continue;
    if (values[field.id] !== undefined) out[field.id] = values[field.id];
  }
  return out;
}

/* ---------- formatting ---------- */

function fmtTime(v: string) {
  const [h, m] = v.split(":").map(Number);
  if (Number.isNaN(h)) return v;
  const suffix = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`;
}

function fmtDate(v: string) {
  const [y, mo, d] = v.split("-").map(Number);
  if (!y || !mo || !d) return v;
  return new Date(y, mo - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatValue(template: FormTemplate, field: Field, value: unknown, values: FormValues, lookups: Lookups = DEFAULT_LOOKUPS): string {
  if (field.type === "computed") {
    const v = computeValue(template, field, values);
    return v === null ? "—" : `${v.toLocaleString("en-US")}${field.unit === "%" ? "%" : field.unit ? ` ${field.unit}` : ""}`;
  }
  if (isEmpty(field, value)) return "—";
  switch (field.type) {
    case "text":
    case "textarea":
      return String(value);
    case "number":
      return `${(value as number).toLocaleString("en-US")}${field.unit ? ` ${field.unit}` : ""}`;
    case "date":
      return fmtDate(String(value));
    case "time":
      return fmtTime(String(value));
    case "datetime": {
      const [d, t] = String(value).split("T");
      return `${fmtDate(d)}, ${fmtTime(t ?? "")}`;
    }
    case "select":
    case "radio":
      return field.options.find((o) => o.value === value)?.label ?? String(value);
    case "multiselect":
      return (value as string[]).map((v) => field.options.find((o) => o.value === v)?.label ?? v).join(", ");
    case "yesno":
      return value ? "Yes" : "No";
    case "personnel":
      return (value as string[]).map(lookups.employeeName).join(", ");
    case "topic":
      return lookups.topicTitle(String(value));
    case "photos":
    case "files": {
      const n = (value as string[]).length;
      return `${n} ${field.type === "photos" ? (n === 1 ? "photo" : "photos") : n === 1 ? "file" : "files"}`;
    }
    case "table":
      return `${(value as TableRow[]).length} ${(value as TableRow[]).length === 1 ? "row" : "rows"}`;
    case "checklist": {
      const answers = value as Record<string, ChecklistAnswer>;
      const labels = checklistLabels(field);
      const counts = { pass: 0, fail: 0, na: 0 };
      for (const item of field.items) {
        const r = answers[item.id]?.r;
        if (r) counts[r]++;
      }
      return [`${counts.pass} ${labels.pass.toLowerCase()}`, `${counts.fail} ${labels.fail.toLowerCase()}`, counts.na ? `${counts.na} ${labels.na}` : ""]
        .filter(Boolean)
        .join(" · ");
    }
    default:
      return String(value);
  }
}

function cell(column: { type: string; options?: { value: string; label: string }[] }, v: unknown) {
  const s = String(v ?? "").trim();
  if (!s) return "—";
  if (column.type === "select") return column.options?.find((o) => o.value === s)?.label ?? s;
  return s;
}

/* ---------- revisions ---------- */

/** Field-level differences between two versions, in human terms. */
export function diffValues(template: FormTemplate, before: FormValues, after: FormValues, lookups: Lookups = DEFAULT_LOOKUPS): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const { field, section } of eachField(template)) {
    if (!isInputField(field)) continue;
    const a = before[field.id];
    const b = after[field.id];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    if (isEmpty(field, a) && isEmpty(field, b)) continue;

    if (field.type === "checklist") {
      const aa = (a as Record<string, ChecklistAnswer>) ?? {};
      const bb = (b as Record<string, ChecklistAnswer>) ?? {};
      const labels = checklistLabels(field);
      const say = (x?: ChecklistAnswer) => (x?.r ? labels[x.r] + (x.note ? ` (“${x.note}”)` : "") : "—");
      for (const item of field.items) {
        if (JSON.stringify(aa[item.id] ?? null) === JSON.stringify(bb[item.id] ?? null)) continue;
        if (!aa[item.id]?.r && !bb[item.id]?.r) continue;
        changes.push({ fieldId: `${field.id}.${item.id}`, label: item.label, section: section.title, before: say(aa[item.id]), after: say(bb[item.id]) });
      }
      continue;
    }

    if (field.type === "table") {
      const ra = (a as TableRow[]) ?? [];
      const rb = (b as TableRow[]) ?? [];
      const ids = new Set([...ra.map((r) => r._id), ...rb.map((r) => r._id)]);
      let n = 0;
      for (const id of ids) {
        n++;
        const x = ra.find((r) => r._id === id);
        const y = rb.find((r) => r._id === id);
        const rowLabel = `${field.label}, row ${n}`;
        const summary = (r: TableRow) => field.columns.map((c) => cell(c, r[c.id])).join(" / ");
        if (!x && y) changes.push({ fieldId: `${field.id}.${id}`, label: rowLabel, section: section.title, before: "—", after: `Added: ${summary(y)}` });
        else if (x && !y) changes.push({ fieldId: `${field.id}.${id}`, label: rowLabel, section: section.title, before: summary(x), after: "Removed" });
        else if (x && y)
          for (const c of field.columns)
            if (cell(c, x[c.id]) !== cell(c, y[c.id]))
              changes.push({ fieldId: `${field.id}.${id}.${c.id}`, label: `${rowLabel} · ${c.label}`, section: section.title, before: cell(c, x[c.id]), after: cell(c, y[c.id]) });
      }
      continue;
    }

    if (field.type === "personnel" || field.type === "multiselect") {
      const sa = new Set((a as string[]) ?? []);
      const sb = new Set((b as string[]) ?? []);
      const name = (v: string) =>
        field.type === "personnel" ? lookups.employeeName(v) : field.options.find((o) => o.value === v)?.label ?? v;
      const added = [...sb].filter((x) => !sa.has(x)).map(name);
      const removed = [...sa].filter((x) => !sb.has(x)).map(name);
      const parts = [added.length ? `added ${added.join(", ")}` : "", removed.length ? `removed ${removed.join(", ")}` : ""].filter(Boolean);
      changes.push({
        fieldId: field.id,
        label: field.label,
        section: section.title,
        before: formatValue(template, field, a, before, lookups),
        after: parts.length ? parts.join("; ").replace(/^./, (c) => c.toUpperCase()) : formatValue(template, field, b, after, lookups),
      });
      continue;
    }

    changes.push({
      fieldId: field.id,
      label: field.label,
      section: section.title,
      before: formatValue(template, field, a, before, lookups),
      after: formatValue(template, field, b, after, lookups),
    });
  }
  return changes;
}

function sectionOf(template: FormTemplate, changeFieldId: string) {
  const root = changeFieldId.split(".")[0];
  return template.sections.find((s) => s.fields.some((f) => f.id === root))?.id;
}

/** Signature slots whose attested sections contain at least one change. */
export function slotsVoidedBy(template: FormTemplate, changes: FieldChange[]): SignatureSlot[] {
  const touched = new Set(changes.map((c) => sectionOf(template, c.fieldId)).filter(Boolean) as string[]);
  if (touched.size === 0) return [];
  return template.signatures.filter((slot) => slot.covers === "all" || slot.covers.some((s) => touched.has(s)));
}

/** Mark signatures void when the information they attest to has changed. */
export function invalidateSignatures(
  template: FormTemplate,
  changes: FieldChange[],
  signatures: Signature[],
  by: string,
  at: string,
): { signatures: Signature[]; voided: Signature[] } {
  const slots = new Set(slotsVoidedBy(template, changes).map((s) => s.id));
  const voided: Signature[] = [];
  const next = signatures.map((s) => {
    if (!s.valid || !slots.has(s.slot)) return s;
    const v = { ...s, valid: false, invalidatedAt: at, invalidatedBy: by, invalidatedReason: "Signed information changed" };
    voided.push(v);
    return v;
  });
  return { signatures: next, voided };
}

/** A record is complete when every required slot holds a valid signature. */
export function completionStatus(template: FormTemplate, signatures: Signature[]): CompletionStatus {
  return template.signatures.every((slot) => !slot.required || validSignatures(signatures, slot.id).length > 0)
    ? "complete"
    : "needs_signatures";
}

/** Slots that need a fresh signature: required slots with none valid, plus any slot whose signature was voided. */
export function slotsNeedingSignature(template: FormTemplate, signatures: Signature[]) {
  return template.signatures.filter((slot) => {
    const valid = validSignatures(signatures, slot.id).length > 0;
    const voided = signatures.some((s) => s.slot === slot.id && !s.valid);
    return (slot.required && !valid) || (voided && !valid);
  });
}

/* ---------- summaries ---------- */

export function summarize(template: FormTemplate, values: FormValues, lookups: Lookups = DEFAULT_LOOKUPS): string {
  const parts: string[] = [];
  for (const id of template.summary ?? []) {
    const found = findField(template, id);
    if (!found) continue;
    const { field } = found;
    const v = values[id];
    if (field.type === "personnel") {
      const n = Array.isArray(v) ? v.length : 0;
      if (n) parts.push(`${n} ${n === 1 ? "person" : "people"}`);
      continue;
    }
    if (field.type === "computed") {
      const c = computeValue(template, field, values);
      if (c !== null) parts.push(`${formatValue(template, field, null, values, lookups)} ${field.label.toLowerCase()}`);
      continue;
    }
    if (field.type === "table") {
      const rows = (v as TableRow[]) ?? [];
      const first = rows[0] ? String(Object.entries(rows[0]).find(([k]) => k !== "_id")?.[1] ?? "") : "";
      if (first) parts.push(rows.length > 1 ? `${first} +${rows.length - 1}` : first);
      continue;
    }
    if (isEmpty(field, v)) continue;
    const text = formatValue(template, field, v, values, lookups);
    parts.push(text.length > 72 ? `${text.slice(0, 70).trimEnd()}…` : text);
  }
  return parts.join(" · ");
}
