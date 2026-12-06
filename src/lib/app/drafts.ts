// Starting, saving and submitting drafts. Drafts live on the device until they sync.

import { dropRemovedCrew, initialValues, pruneHidden } from "../forms/engine";
import { getTemplate } from "../forms/templates";
import type { Draft, Employee, FormContext, FormValues, Project, Submission } from "../data/types";
import type { DataAdapter, RevisionPayload, SubmissionPayload } from "../data/adapter";
import { drafts } from "../device/db";
import { uuid, type SyncEngine } from "../sync/engine";

export function projectContext(p: Project, employees: Employee[]): FormContext["project"] {
  const name = (id: string | null) => {
    const e = employees.find((x) => x.id === id);
    return e ? `${e.firstName} ${e.lastName}` : "—";
  };
  return {
    id: p.id,
    number: p.number,
    name: p.name,
    address: `${p.address.line1}, ${p.address.city}, ${p.address.state} ${p.address.zip}`,
    divisionId: p.divisionId,
    superintendent: name(p.superintendentId),
    pm: name(p.pmId),
  };
}

/** Values carried over from the last form of this type on the project (fields marked carryForward). */
export function carriedValues(templateId: string, prior: Submission | null | undefined): FormValues {
  if (!prior) return {};
  const template = getTemplate(templateId);
  const out: FormValues = {};
  for (const s of template.sections) for (const f of s.fields) if (f.carryForward && prior.values[f.id] !== undefined) out[f.id] = structuredClone(prior.values[f.id]);
  return out;
}

export async function startDraft(templateId: string, project: Project, me: Employee, employees: Employee[], prior?: Submission | null): Promise<Draft> {
  const template = getTemplate(templateId);
  const now = new Date();
  const active = new Set(employees.filter((e) => e.active).map((e) => e.id));
  const assigned = project.personnelIds.filter((id) => active.has(id) && employees.find((e) => e.id === id)?.roles.some((r) => r === "employee" || r === "foreman"));
  const draft: Draft = {
    id: uuid(),
    templateId,
    projectId: project.id,
    values: { ...initialValues(template, { assignedPersonnel: assigned, now }), ...carriedValues(templateId, prior) },
    signatures: [],
    attachments: [],
    context: {
      employee: { id: me.id, name: `${me.firstName} ${me.lastName}`, number: me.employeeNumber, title: me.title },
      project: projectContext(project, employees),
      startedAt: now.toISOString(),
      gps: null,
      weather: null,
    },
    startedAt: now.toISOString(),
    updatedAt: now.toISOString(),
    state: "editing",
    ownerId: me.id,
    untouched: true,
  };
  await drafts.put(draft);
  return draft;
}

/** A form of this type already filed for the project on that date (Daily Reports are one per project per day). */
export async function filedOn(adapter: DataAdapter | null, templateId: string, projectId: string, date: string): Promise<Submission | null> {
  if (!adapter) return null;
  const rows = await adapter.listSubmissions({ projectIds: [projectId], templateIds: [templateId], from: date, to: date }).catch(() => []);
  return rows[0] ?? null;
}

/**
 * Start a form and return where to go. Carries forward subs, equipment etc. from the last one on the project.
 * One-per-day forms (the Daily Report) resume today's open draft, or open today's filed report instead of a second one.
 */
export async function beginForm(adapter: DataAdapter | null, templateId: string, project: Project, me: Employee, employees: Employee[]): Promise<string> {
  const template = getTemplate(templateId);
  if (template.onePerProjectDay) {
    const today = localDate(new Date().toISOString());
    const mine = await drafts.list(me.id);
    const open = mine.find((d) => d.state === "editing" && !d.revisionOf && d.templateId === templateId && d.projectId === project.id);
    if (open) return `/forms/fill/?d=${open.id}`;
    const queued = mine.find((d) => d.state === "queued" && !d.revisionOf && d.templateId === templateId && d.projectId === project.id && (template.dateField ? d.values[template.dateField] === today : true));
    if (queued) return "/forms/?tab=mine";
    const filed = await filedOn(adapter, templateId, project.id, today);
    if (filed) return `/forms/view/?id=${filed.id}&filed=1`;
  }
  const carries = template.sections.some((s) => s.fields.some((f) => f.carryForward));
  const prior = carries && adapter ? ((await adapter.listSubmissions({ projectIds: [project.id], templateIds: [templateId] }).catch(() => []))[0] ?? null) : null;
  const d = await startDraft(templateId, project, me, employees, prior);
  return `/forms/fill/?d=${d.id}`;
}

export async function startRevision(s: Submission, me: Employee): Promise<Draft> {
  const existing = (await drafts.list(me.id)).find((d) => d.revisionOf?.submissionId === s.id && d.state === "editing");
  if (existing) return existing;
  const draft: Draft = {
    id: uuid(),
    templateId: s.templateId,
    projectId: s.projectId,
    values: structuredClone(s.values),
    signatures: structuredClone(s.signatures),
    attachments: structuredClone(s.attachments),
    context: s.context,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    state: "editing",
    ownerId: me.id,
    revisionOf: { submissionId: s.id, baseVersion: s.version },
  };
  await drafts.put(draft);
  return draft;
}

function localDate(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Move a finished draft into the outbox. The idempotency key is the draft id, so a double tap can't submit twice. */
export async function submitDraft(draft: Draft, engine: SyncEngine, reason?: string) {
  const template = getTemplate(draft.templateId);
  const values = pruneHidden(template, draft.values);
  const mediaIds = draft.attachments.map((a) => a.id);
  const label = `${template.name} · ${draft.context.project.number}`;
  await drafts.put({ ...draft, values, state: "queued", untouched: undefined, updatedAt: new Date().toISOString() });

  if (draft.revisionOf) {
    const payload: RevisionPayload = {
      submissionId: draft.revisionOf.submissionId,
      baseVersion: draft.revisionOf.baseVersion,
      values,
      signatures: draft.signatures,
      attachments: draft.attachments,
      reason: reason?.trim() || "Revised",
      // The server records who revised it from the session; this is informational.
      editedBy: draft.ownerId ?? draft.context.employee.id,
      editedByName: draft.ownerId && draft.ownerId !== draft.context.employee.id ? "" : draft.context.employee.name,
      mediaIds,
    };
    return engine.enqueue({ kind: "revision", refId: draft.id, label, projectId: draft.projectId, payload, idempotencyKey: `rev-${draft.id}`, ownerId: draft.ownerId ?? draft.context.employee.id });
  }

  const payload: SubmissionPayload = {
    submission: {
      id: `sub-${draft.id}`,
      idempotencyKey: draft.id,
      templateId: template.id,
      templateVersion: template.version,
      projectId: draft.projectId,
      divisionId: draft.context.project.divisionId,
      submittedBy: draft.context.employee.id,
      submittedByName: draft.context.employee.name,
      formDate: (template.dateField && typeof values[template.dateField] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(values[template.dateField] as string) ? (values[template.dateField] as string) : localDate(draft.startedAt)),
      startedAt: draft.startedAt,
      values,
      // Crew signatures from anyone unticked after signing don't go in the record.
      signatures: dropRemovedCrew(template, values, draft.signatures),
      attachments: draft.attachments,
      context: draft.context,
    },
    mediaIds,
  };
  return engine.enqueue({ kind: "submission", refId: draft.id, label, projectId: draft.projectId, payload, idempotencyKey: draft.id, id: `ob-${draft.id}`, ownerId: draft.context.employee.id });
}
