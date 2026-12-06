// The form engine: pure functions over a template and its values. No React, no storage,
// so the same code validates in the browser, in tests and (ported) in a database function.

import type { Attachment, CompletionStatus, CorrectiveAction, FieldChange, FormValues, Signature, Submission } from "../data/types";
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

export function computedBlocked(template: FormTemplate, field: ComputedField, values: FormValues) {
  const v = computeValue(template, field, values);
  return field.blockAbove !== undefined && v !== null && v > field.blockAbove;
}

/* ---------- checklist items at risk and their corrective actions ---------- */

export interface FailedItem {
  /** "field.item" */
  key: string;
  label: string;
  note: string;
}

export function failedItems(template: FormTemplate, values: FormValues): FailedItem[] {
  const out: FailedItem[] = [];
  for (const { field } of eachField(template)) {
    if (field.type !== "checklist" || !isVisible(field, values)) continue;
    const answers = (values[field.id] as Record<string, ChecklistAnswer>) ?? {};
    for (const item of field.items) if (answers[item.id]?.r === "fail") out.push({ key: `${field.id}.${item.id}`, label: item.label, note: answers[item.id]?.note?.trim() ?? "" });
  }
  return out;
}

/** The table that tracks corrective actions for failed checklist items, if the template has one. */
export function actionsTable(template: FormTemplate) {
  for (const { field } of eachField(template)) if (field.type === "table" && field.actionsForFailed) return field;
  return null;
}

/**
 * Keep one corrective-action row per failed item: add a row for each newly failed item (issue prefilled from the
 * item and its note), and drop auto rows nobody filled in once their item is no longer failed. While a row is
 * still auto (`_auto`), its issue follows the item's note; typing in the issue cell makes it the person's own.
 */
export function syncActionRows(template: FormTemplate, values: FormValues): FormValues {
  const table = actionsTable(template);
  if (!table?.actionsForFailed) return values;
  const issueCol = table.actionsForFailed.issueColumn;
  const failed = new Map(failedItems(template, values).map((f) => [f.key, f]));
  const rows = (values[table.id] as TableRow[]) ?? [];
  const issueText = (f: FailedItem) => (f.note ? `${f.label}: ${f.note}` : f.label);
  let changed = false;
  const next: TableRow[] = [];
  for (const r of rows) {
    const f = r._item ? failed.get(r._item) : undefined;
    if (r._item && !f) {
      const filled = table.columns.some((c) => c.id !== issueCol && c.id !== "status" && String(r[c.id] ?? "").trim());
      if (!filled && r._auto) {
        changed = true;
        continue;
      }
    }
    if (f && r._auto && r[issueCol] !== issueText(f)) {
      next.push({ ...r, [issueCol]: issueText(f) });
      changed = true;
      continue;
    }
    next.push(r);
  }
  for (const f of failed.values()) {
    if (next.some((r) => r._item === f.key)) continue;
    next.push({ _id: rowId(), _item: f.key, _auto: "1", [issueCol]: issueText(f), status: "open" } as TableRow);
    changed = true;
  }
  return changed ? { ...values, [table.id]: next } : values;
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
    case "date":
    case "datetime": {
      if (!field.noFuture) return null;
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const now = `${today}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const v = String(value);
      return (field.type === "date" ? v > today : v.slice(0, 16) > now) ? "Can’t be in the future" : null;
    }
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
          if (col.required && !String(row[col.id] ?? "").trim()) return `Fill in “${col.label}” on every row`;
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

/** Everyone ticked on the form's crew list, including the person filling it in. */
export function crewList(template: FormTemplate, values: FormValues): string[] {
  return crewToSign(template, values);
}

/** Whether a slot must be signed for these values (a conditional slot only counts while its trigger is on). */
export function slotRequired(template: FormTemplate, slot: SignatureSlot, values?: FormValues): boolean {
  if (slot.requiredWhenWarn) {
    if (!values) return false;
    const f = findField(template, slot.requiredWhenWarn)?.field;
    return f?.type === "computed" ? computedWarning(template, f, values) : false;
  }
  return !!slot.required;
}

/** Whether to show a slot at all. Conditional slots appear once triggered, or once someone has signed them. */
export function slotShown(template: FormTemplate, slot: SignatureSlot, values: FormValues, signatures: Signature[]) {
  return !slot.requiredWhenWarn || slotRequired(template, slot, values) || signatures.some((s) => s.slot === slot.id);
}

/* ---------- approvals ---------- */

/** The project roles an approval slot resolves to. */
export interface ProjectApprovers {
  superintendentId: string | null;
  pmId: string | null;
}

/** Approval slots are signed by the project's superintendent or PM, from their own sign-in. */
export function isApproval(slot: Pick<SignatureSlot, "who">) {
  return slot.who === "supervisor" || slot.who === "pm";
}

/** Who can sign an approval slot on this project: never the person who filed the form. */
export function slotApprovers(slot: Pick<SignatureSlot, "who">, project: ProjectApprovers | null | undefined, submittedBy: string): string[] {
  if (!project || !isApproval(slot)) return [];
  const ids = slot.who === "pm" ? [project.pmId] : [project.superintendentId, project.pmId];
  return [...new Set(ids.filter((x): x is string => !!x))].filter((id) => id !== submittedBy);
}

/** "the project's superintendent or PM" / "the project's PM", for messages. */
export function approverRole(slot: Pick<SignatureSlot, "who">) {
  return slot.who === "pm" ? "the project’s PM" : "the project’s superintendent or PM";
}

export interface SignerContext {
  /** The person the record belongs to. Only they sign "submitter" slots. */
  submittedBy: string;
  /** The person sending the signature. */
  actorId: string;
  values: FormValues;
  /** The project's superintendent and PM, who sign approval slots. Without it, approvals are refused. */
  project?: ProjectApprovers | null;
  /** The company roster. Named-worker slots and visitor names are checked against it. */
  roster?: RosterEntry[];
}

export interface RosterEntry {
  id: string;
  name: string;
}

/** Names compare without case or extra spaces: "wade  lusk" is Wade Lusk. */
export function sameName(a: string | null | undefined, b: string | null | undefined) {
  const n = (x: string | null | undefined) => (x ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return n(a) !== "" && n(a) === n(b);
}

/** The person a named-worker slot belongs to: the name written in its field, and their roster id if they're on it. */
export function namedSigner(template: FormTemplate, slot: SignatureSlot, values: FormValues, roster: RosterEntry[] = []): { name: string; id: string | null; field: string } | null {
  if (!slot.namedBy) return null;
  const field = findField(template, slot.namedBy)?.field;
  const name = typeof values[slot.namedBy] === "string" ? (values[slot.namedBy] as string).trim().replace(/\s+/g, " ") : "";
  return { name, id: roster.find((e) => sameName(e.name, name))?.id ?? null, field: field?.label ?? slot.namedBy };
}

/** A visitor's typed name that belongs to someone on the roster: they sign as themselves, not as a visitor. */
export function rosterNameClash(name: string, roster: RosterEntry[] = []) {
  return roster.find((e) => sameName(e.name, name)) ?? null;
}

/** Why this signature can't go in its slot, or null when it can. The same rule runs on the server. */
export function signerError(template: FormTemplate, sig: Signature, ctx: SignerContext): string | null {
  const slot = template.signatures.find((s) => s.id === sig.slot);
  if (!slot) return `Unknown signature slot ${sig.slot}`;
  if (slot.who === "submitter" && (sig.signerId !== ctx.submittedBy || ctx.actorId !== ctx.submittedBy))
    return `Only the person who filed this form can sign “${slot.label}”`;
  if (isApproval(slot)) {
    if (sig.signerId && sig.signerId === ctx.submittedBy) return `You can’t approve a form you filed (“${slot.label}”)`;
    if (!sig.signerId || !slotApprovers(slot, ctx.project, ctx.submittedBy).includes(sig.signerId)) return `Only ${approverRole(slot)} can sign “${slot.label}”`;
    if (ctx.actorId !== sig.signerId) return `“${slot.label}” is signed by the approver, from their own sign-in`;
  }
  if (slot.who === "crew" && sig.signerId && !crewList(template, ctx.values).includes(sig.signerId)) return `${sig.signerName} isn’t on the attendee list`;
  if (slot.who === "crew" && !sig.signerId && rosterNameClash(sig.signerName, ctx.roster))
    return `${sig.signerName} is on the company roster. Add them to the crew list instead of signing as a visitor.`;
  if (slot.who === "worker") {
    if (slot.independent && sig.signerId) {
      if (sig.signerId === ctx.submittedBy) return `${sig.signerName} filed this form and can’t also sign “${slot.label}”`;
      const approvers = [ctx.project?.superintendentId, ctx.project?.pmId];
      if (approvers.includes(sig.signerId)) return `${sig.signerName} approves this project’s forms and can’t sign “${slot.label}”`;
    }
    const named = namedSigner(template, slot, ctx.values, ctx.roster);
    if (named) {
      if (!named.name) return `Fill in “${named.field}” before “${slot.label}” is signed`;
      if (!sameName(sig.signerName, named.name) || (sig.signerId ?? null) !== named.id) return `“${slot.label}” is signed by ${named.name}, the person named on the form`;
    }
  }
  return null;
}

export function firstSignerError(template: FormTemplate, sigs: Signature[], ctx: SignerContext): string | null {
  for (const s of sigs) {
    const e = signerError(template, s, ctx);
    if (e) return e;
  }
  return null;
}

/** Crew signatures from people no longer ticked on the crew list don't count: void them (records) ... */
export function voidRemovedCrew(template: FormTemplate, values: FormValues, signatures: Signature[], by: string, at: string): { signatures: Signature[]; voided: Signature[] } {
  const crew = new Set(crewList(template, values));
  const crewSlots = new Set(template.signatures.filter((s) => s.who === "crew").map((s) => s.id));
  const voided: Signature[] = [];
  const next = signatures.map((s) => {
    if (!s.valid || !crewSlots.has(s.slot) || !s.signerId || crew.has(s.signerId)) return s;
    const v = { ...s, valid: false, invalidatedAt: at, invalidatedBy: by, invalidatedReason: "Removed from the attendee list" };
    voided.push(v);
    return v;
  });
  return { signatures: next, voided };
}

/** ... or drop them (drafts, where nothing was filed yet). */
export function dropRemovedCrew(template: FormTemplate, values: FormValues, signatures: Signature[]): Signature[] {
  const crew = new Set(crewList(template, values));
  const crewSlots = new Set(template.signatures.filter((s) => s.who === "crew").map((s) => s.id));
  const next = signatures.filter((s) => !crewSlots.has(s.slot) || !s.signerId || crew.has(s.signerId));
  return next.length === signatures.length ? signatures : next;
}

export interface ValidateOptions {
  /** The person filling the form in. Crew slots need every other ticked attendee. */
  submitterId?: string;
}

export function validate(template: FormTemplate, values: FormValues, signatures: Signature[] = [], opts: ValidateOptions = {}): ValidationResult {
  const fieldErrors: Record<string, string> = {};
  let firstErrorId: string | null = null;
  const actions = actionsTable(template);
  const failed = actions ? failedItems(template, values) : [];
  for (const { field } of eachField(template)) {
    if (!isVisible(field, values)) continue;
    let err = validateField(field, values[field.id]);
    if (!err && field.type === "computed" && computedBlocked(template, field, values)) err = field.blockLabel ?? `Over ${field.blockAbove}${field.unit ?? ""}`;
    if (!err && actions && field.id === actions.id && failed.length) {
      const rows = (values[field.id] as TableRow[]) ?? [];
      const missing = failed.filter((f) => !rows.some((r) => r._item === f.key));
      if (missing.length) err = `${missing.length} item${missing.length === 1 ? "" : "s"} at risk ${missing.length === 1 ? "has" : "have"} no corrective action`;
    }
    if (err) {
      fieldErrors[field.id] = err;
      firstErrorId ??= field.id;
    }
  }
  const signatureErrors: Record<string, string> = {};
  for (const slot of template.signatures) {
    // Approvals never hold up a submission: the slot goes to the approver as a request.
    if (isApproval(slot)) continue;
    const valid = validSignatures(signatures, slot.id);
    const required = slotRequired(template, slot, values);
    if (required && slot.who === "crew") {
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
    if (required && valid.length === 0) {
      signatureErrors[slot.id] = slot.requiredWhenWarn ? `${slot.label} is required for this form` : "Signature required";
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
  const sigRequired = template.signatures.filter((s) => !isApproval(s) && slotRequired(template, s, values));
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

/**
 * A Daily Report that says a toolbox talk was held when none was filed for that job and day. The app records what it
 * found when the report was filed (toolbox_on_file), so the record, the PDF and the CSV all flag it.
 */
export function toolboxNotOnFile(field: Pick<Field, "id">, values: FormValues) {
  return field.id === "toolbox_held" && values.toolbox_held === true && values.toolbox_on_file === false;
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
      if (value && toolboxNotOnFile(field, values)) return "Yes, but no toolbox talk was on file";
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

/** A table cell as people read it: option labels, names for person columns, dates spelled out. Empty is "". */
export function cellText(column: { type: string; options?: { value: string; label: string }[] }, v: unknown, lookups: Lookups = DEFAULT_LOOKUPS) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (column.type === "select") return column.options?.find((o) => o.value === s)?.label ?? s;
  if (column.type === "person") return lookups.employeeName(s);
  if (column.type === "date") return fmtDate(s);
  return s;
}

function cell(column: { type: string; options?: { value: string; label: string }[] }, v: unknown, lookups: Lookups = DEFAULT_LOOKUPS) {
  return cellText(column, v, lookups) || "—";
}

/** formatValue with nothing hidden behind a count: every table row and every item not marked safe. For exports. */
export function formatValueFull(template: FormTemplate, field: Field, value: unknown, values: FormValues, lookups: Lookups = DEFAULT_LOOKUPS): string {
  if (field.type === "table") {
    const rows = (value as TableRow[]) ?? [];
    return rows.map((r) => field.columns.map((c) => cellText(c, r[c.id], lookups)).filter(Boolean).join(" / ")).join("; ");
  }
  if (field.type === "checklist") {
    const answers = (value as Record<string, ChecklistAnswer>) ?? {};
    const labels = checklistLabels(field);
    const flagged = field.items.filter((i) => answers[i.id]?.r === "fail").map((i) => `${labels.fail}: ${i.label}${answers[i.id]?.note ? ` (${answers[i.id]!.note})` : ""}`);
    const base = formatValue(template, field, value, values, lookups);
    return flagged.length ? `${base}. ${flagged.join("; ")}` : base;
  }
  const out = formatValue(template, field, value, values, lookups);
  return out === "—" ? "" : out;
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
        const summary = (r: TableRow) => field.columns.map((c) => cell(c, r[c.id], lookups)).join(" / ");
        if (!x && y) changes.push({ fieldId: `${field.id}.${id}`, label: rowLabel, section: section.title, before: "—", after: `Added: ${summary(y)}` });
        else if (x && !y) changes.push({ fieldId: `${field.id}.${id}`, label: rowLabel, section: section.title, before: summary(x), after: "Removed" });
        else if (x && y)
          for (const c of field.columns)
            if (cell(c, x[c.id], lookups) !== cell(c, y[c.id], lookups))
              changes.push({ fieldId: `${field.id}.${id}.${c.id}`, label: `${rowLabel} · ${c.label}`, section: section.title, before: cell(c, x[c.id], lookups), after: cell(c, y[c.id], lookups) });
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
export function completionStatus(template: FormTemplate, signatures: Signature[], values?: FormValues): CompletionStatus {
  return template.signatures.every((slot) => !slotRequired(template, slot, values) || validSignatures(signatures, slot.id).length > 0)
    ? "complete"
    : "needs_signatures";
}

/** Slots that need a fresh signature: required slots with none valid, plus any slot whose signature was voided. */
export function slotsNeedingSignature(template: FormTemplate, signatures: Signature[], values?: FormValues) {
  return template.signatures.filter((slot) => {
    const valid = validSignatures(signatures, slot.id).length > 0;
    const voided = signatures.some((s) => s.slot === slot.id && !s.valid);
    return (slotRequired(template, slot, values) && !valid) || (voided && !valid);
  });
}

/** Every slot still owed is an approval: the record is filed and waiting on the approver. */
export function awaitingApprovalOnly(template: FormTemplate, signatures: Signature[], values?: FormValues) {
  const owed = slotsNeedingSignature(template, signatures, values);
  return owed.length > 0 && owed.every(isApproval);
}

/**
 * One status vocabulary for the app, the PDF, the CSVs and the ZIP index: a record is complete, filed and waiting
 * only on an approval, or still missing a signature from the people on the job.
 */
export type RecordState = "complete" | "awaiting_approval" | "needs_signatures";
export const RECORD_STATE_LABEL: Record<RecordState, string> = {
  complete: "Complete",
  awaiting_approval: "Awaiting approval",
  needs_signatures: "Needs signatures",
};
export function recordState(template: FormTemplate, s: Pick<Submission, "status" | "signatures" | "values">): RecordState {
  if (s.status === "complete") return "complete";
  return awaitingApprovalOnly(template, s.signatures, s.values) ? "awaiting_approval" : "needs_signatures";
}

/* ---------- corrective actions as records ---------- */

/**
 * The corrective actions an inspection's table describes, merged with the ones already on file.
 * New rows become open actions ("Fixed on the spot" rows are filed already closed). Open actions follow
 * edits to their row; closed ones are history and stay as they are. Open actions whose row was removed go.
 */
export function syncActions(
  template: FormTemplate,
  s: Pick<Submission, "id" | "templateId" | "formDate" | "projectId" | "divisionId" | "values" | "attachments" | "submittedBy" | "submittedByName" | "submittedAt" | "context">,
  existing: CorrectiveAction[],
  now: string,
  /** Who is filing or revising: they close any row marked "Fixed on the spot". */
  actor: { id: string; name: string } = { id: s.submittedBy, name: s.submittedByName },
): { upsert: CorrectiveAction[]; remove: string[] } {
  const table = actionsTable(template);
  if (!table) return { upsert: [], remove: [] };
  const rows = ((s.values[table.id] as TableRow[]) ?? []).filter((r) => String(r[table.actionsForFailed?.issueColumn ?? "issue"] ?? "").trim());
  const issueCol = table.actionsForFailed?.issueColumn ?? "issue";
  const byId = new Map(existing.map((a) => [a.id, a]));
  const upsert: CorrectiveAction[] = [];
  const evidence = (key: string | null): { note: string; photos: Attachment[] } => {
    if (!key) return { note: "", photos: [] };
    const [fid, iid] = key.split(".");
    const a = ((s.values[fid] as Record<string, ChecklistAnswer>) ?? {})[iid];
    const ids = new Set(a?.photos ?? []);
    return { note: a?.note?.trim() ?? "", photos: s.attachments.filter((x) => ids.has(x.id)) };
  };
  for (const r of rows) {
    const id = `${s.id}.${r._id}`;
    const prev = byId.get(id);
    const itemKey = r._item || null;
    const { note, photos } = evidence(itemKey);
    const fixed = r.status === "fixed" || r.status === "closed";
    const fields = { issue: String(r[issueCol]).trim(), ownerId: r.owner || null, due: r.due || null, note, photos, itemKey };
    if (prev && prev.status === "closed") continue;
    const base: CorrectiveAction = prev
      ? { ...prev, ...fields }
      : {
          id,
          submissionId: s.id,
          rowId: r._id,
          templateId: s.templateId,
          formDate: s.formDate,
          projectId: s.projectId,
          projectNumber: s.context.project.number,
          projectName: s.context.project.name,
          divisionId: s.divisionId,
          ...fields,
          status: "open",
          createdAt: now,
          createdBy: s.submittedBy,
          createdByName: s.submittedByName,
          closedAt: null,
          closedBy: null,
          closedByName: null,
          closeNote: null,
          closePhotos: [],
        };
    upsert.push(
      fixed
        ? { ...base, status: "closed", closedAt: now, closedBy: actor.id, closedByName: actor.name, closeNote: r.status === "fixed" ? "Fixed on the spot" : "Closed on the inspection" }
        : base,
    );
  }
  const kept = new Set(rows.map((r) => `${s.id}.${r._id}`));
  const remove = existing.filter((a) => a.submissionId === s.id && a.status === "open" && !kept.has(a.id)).map((a) => a.id);
  return { upsert, remove };
}

/** An action's short title: the checklist item it came from, without the inspector's note repeated after it. */
export function actionTitle(a: Pick<CorrectiveAction, "issue" | "note">) {
  const note = a.note?.trim();
  return note && a.issue.endsWith(`: ${note}`) ? a.issue.slice(0, -(note.length + 2)) : a.issue;
}

export function actionOverdue(a: Pick<CorrectiveAction, "status" | "due">, today: string) {
  return a.status === "open" && !!a.due && a.due < today;
}

/* ---------- summaries ---------- */

export function summarize(template: FormTemplate, values: FormValues, lookups: Lookups = DEFAULT_LOOKUPS, opts: { full?: boolean } = {}): string {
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
      const first = rows[0] ? String(Object.entries(rows[0]).find(([k]) => !k.startsWith("_"))?.[1] ?? "") : "";
      if (first) parts.push(rows.length > 1 ? `${first} +${rows.length - 1}` : first);
      continue;
    }
    if (isEmpty(field, v)) continue;
    const text = formatValue(template, field, v, values, lookups);
    parts.push(!opts.full && text.length > 72 ? `${text.slice(0, 70).trimEnd()}…` : text);
  }
  return parts.join(" · ");
}
