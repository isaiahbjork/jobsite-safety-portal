// Row <-> domain mappers for the Supabase backend. Column names are the snake_case form of the
// fields in ../types.ts; see supabase/migrations/0001_schema.sql.

import type { CorrectiveAction, Division, Employee, LibraryDocument, Project, ProjectActivity, Role, Submission, SubmissionVersion, Tile, ToolboxTopic } from "../types";

export interface EmployeeRow {
  id: string;
  auth_user_id: string | null;
  employee_number: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  title: string;
  trade: string | null;
  roles: Role[];
  division_id: string | null;
  active: boolean;
  hired_on: string;
  extra_tiles: Tile[];
  removed_tiles: Tile[];
  project_grants: string[];
  division_grants: string[];
}

export function toEmployee(r: EmployeeRow): Employee {
  return {
    id: r.id,
    employeeNumber: r.employee_number,
    firstName: r.first_name,
    lastName: r.last_name,
    email: r.email,
    phone: r.phone,
    title: r.title,
    trade: r.trade ?? undefined,
    roles: r.roles,
    divisionId: r.division_id,
    active: r.active,
    hiredOn: r.hired_on,
    access: { extraTiles: r.extra_tiles, removedTiles: r.removed_tiles, projectIds: r.project_grants, divisionIds: r.division_grants },
  };
}

export function fromEmployee(e: Employee): Omit<EmployeeRow, "auth_user_id"> {
  return {
    id: e.id,
    employee_number: e.employeeNumber,
    first_name: e.firstName,
    last_name: e.lastName,
    email: e.email.trim().toLowerCase(),
    phone: e.phone,
    title: e.title,
    trade: e.trade ?? null,
    roles: e.roles,
    division_id: e.divisionId,
    active: e.active,
    hired_on: e.hiredOn,
    extra_tiles: e.access.extraTiles,
    removed_tiles: e.access.removedTiles,
    project_grants: e.access.projectIds,
    division_grants: e.access.divisionIds,
  };
}

export interface DivisionRow {
  id: string;
  code: string;
  name: string;
  manager_id: string | null;
}
export const toDivision = (r: DivisionRow): Division => ({ id: r.id, code: r.code, name: r.name, managerId: r.manager_id });
export const fromDivision = (d: Division): DivisionRow => ({ id: d.id, code: d.code, name: d.name, manager_id: d.managerId });

export interface ProjectRow {
  id: string;
  number: string;
  name: string;
  client: string;
  address_line1: string;
  city: string;
  state: string;
  zip: string;
  lat: number | null;
  lng: number | null;
  division_id: string;
  pm_id: string | null;
  superintendent_id: string | null;
  start_date: string;
  end_date: string | null;
  status: Project["status"];
  nearest_hospital: string | null;
  muster_point: string | null;
  project_personnel?: { employee_id: string }[];
}

export function toProject(r: ProjectRow): Project {
  return {
    id: r.id,
    number: r.number,
    name: r.name,
    client: r.client,
    address: { line1: r.address_line1, city: r.city, state: r.state, zip: r.zip },
    gps: { lat: r.lat ?? 0, lng: r.lng ?? 0 },
    divisionId: r.division_id,
    pmId: r.pm_id,
    superintendentId: r.superintendent_id,
    personnelIds: (r.project_personnel ?? []).map((x) => x.employee_id),
    startDate: r.start_date,
    endDate: r.end_date,
    status: r.status,
    nearestHospital: r.nearest_hospital ?? undefined,
    musterPoint: r.muster_point ?? undefined,
  };
}

export function fromProject(p: Project): Omit<ProjectRow, "project_personnel"> {
  return {
    id: p.id,
    number: p.number,
    name: p.name,
    client: p.client,
    address_line1: p.address.line1,
    city: p.address.city,
    state: p.address.state,
    zip: p.address.zip,
    lat: p.gps.lat,
    lng: p.gps.lng,
    division_id: p.divisionId,
    pm_id: p.pmId,
    superintendent_id: p.superintendentId,
    start_date: p.startDate,
    end_date: p.endDate,
    status: p.status,
    nearest_hospital: p.nearestHospital ?? null,
    muster_point: p.musterPoint ?? null,
  };
}

export interface TopicRow {
  id: string;
  title: string;
  category: string;
  summary: string;
  points: string[];
  active: boolean;
  updated_at: string;
}
export const toTopic = (r: TopicRow): ToolboxTopic => ({ id: r.id, title: r.title, category: r.category, summary: r.summary, points: r.points, active: r.active, updatedAt: r.updated_at });
export const fromTopic = (t: ToolboxTopic): TopicRow => ({ id: t.id, title: t.title, category: t.category, summary: t.summary, points: t.points, active: t.active, updated_at: new Date().toISOString() });

export interface DocumentRow {
  id: string;
  title: string;
  category: LibraryDocument["category"];
  description: string;
  file_name: string;
  mime_type: string;
  size: number;
  version: number;
  sort_order: number;
  storage_path: string | null;
  source_url: string | null;
  updated_at: string;
  updated_by: string | null;
  library_document_history?: { version: number; file_name: string; updated_at: string; updated_by: string | null }[];
}

export function toDocument(r: DocumentRow): LibraryDocument {
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    description: r.description,
    fileName: r.file_name,
    mimeType: r.mime_type,
    size: Number(r.size),
    version: r.version,
    sortOrder: r.sort_order,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by ?? "",
    source: r.storage_path ? { kind: "blob", key: r.storage_path } : { kind: "url", url: r.source_url ?? "" },
    history: (r.library_document_history ?? [])
      .map((h) => ({ version: h.version, fileName: h.file_name, updatedAt: h.updated_at, updatedBy: h.updated_by ?? "" }))
      .sort((a, b) => a.version - b.version),
  };
}

export interface SubmissionRow {
  id: string;
  idempotency_key: string;
  template_id: string;
  template_version: number;
  project_id: string;
  division_id: string;
  submitted_by: string;
  submitted_by_name: string;
  form_date: string;
  started_at: string;
  submitted_at: string;
  values: Submission["values"];
  signatures: Submission["signatures"];
  attachments: Submission["attachments"];
  context: Submission["context"];
  status: Submission["status"];
  version: number;
  revised_at: string | null;
  revised_by: string | null;
  revised_by_name: string | null;
}

export function toSubmission(r: SubmissionRow): Submission {
  return {
    id: r.id,
    idempotencyKey: r.idempotency_key,
    templateId: r.template_id,
    templateVersion: r.template_version,
    projectId: r.project_id,
    divisionId: r.division_id,
    submittedBy: r.submitted_by,
    submittedByName: r.submitted_by_name,
    formDate: r.form_date,
    startedAt: r.started_at,
    submittedAt: r.submitted_at,
    values: r.values,
    signatures: r.signatures,
    attachments: r.attachments,
    context: r.context,
    status: r.status,
    version: r.version,
    revisedAt: r.revised_at,
    revisedBy: r.revised_by,
    revisedByName: r.revised_by_name,
  };
}

export interface VersionRow {
  id: string;
  submission_id: string;
  version: number;
  kind?: "edit" | "signature";
  values: SubmissionVersion["values"];
  signatures: SubmissionVersion["signatures"];
  attachments: SubmissionVersion["attachments"];
  edited_by: string;
  edited_by_name: string;
  edited_at: string;
  reason: string;
  changes: SubmissionVersion["changes"];
  invalidated_signature_ids: string[];
}

export function toVersion(r: VersionRow): SubmissionVersion {
  return {
    id: r.id,
    submissionId: r.submission_id,
    version: r.version,
    kind: r.kind ?? "edit",
    values: r.values,
    signatures: r.signatures,
    attachments: r.attachments,
    editedBy: r.edited_by,
    editedByName: r.edited_by_name,
    editedAt: r.edited_at,
    reason: r.reason,
    changes: r.changes,
    invalidatedSignatureIds: r.invalidated_signature_ids,
  };
}

export interface ActionRow {
  id: string;
  submission_id: string;
  row_id: string;
  template_id: string;
  form_date: string;
  project_id: string;
  project_number: string;
  project_name: string;
  division_id: string;
  item_key: string | null;
  issue: string;
  note: string;
  photos: CorrectiveAction["photos"];
  owner_id: string | null;
  due: string | null;
  status: CorrectiveAction["status"];
  created_at: string;
  created_by: string;
  created_by_name: string;
  closed_at: string | null;
  closed_by: string | null;
  closed_by_name: string | null;
  close_note: string | null;
  close_photos: CorrectiveAction["closePhotos"];
}

export function toAction(r: ActionRow): CorrectiveAction {
  return {
    id: r.id,
    submissionId: r.submission_id,
    rowId: r.row_id,
    templateId: r.template_id,
    formDate: r.form_date,
    projectId: r.project_id,
    projectNumber: r.project_number,
    projectName: r.project_name,
    divisionId: r.division_id,
    itemKey: r.item_key,
    issue: r.issue,
    note: r.note,
    photos: r.photos ?? [],
    ownerId: r.owner_id,
    due: r.due,
    status: r.status,
    createdAt: r.created_at,
    createdBy: r.created_by,
    createdByName: r.created_by_name,
    closedAt: r.closed_at,
    closedBy: r.closed_by,
    closedByName: r.closed_by_name,
    closeNote: r.close_note,
    closePhotos: r.close_photos ?? [],
  };
}

export interface ActivityRow {
  id: string;
  project_id: string;
  template_id: ProjectActivity["templateId"];
  form_date: string;
  submitted_by: string;
  submitted_by_name: string;
  submitted_at: string;
  status: ProjectActivity["status"];
  topic: string | null;
}

export function toActivity(r: ActivityRow): ProjectActivity {
  return {
    id: r.id,
    projectId: r.project_id,
    templateId: r.template_id,
    formDate: r.form_date,
    submittedBy: r.submitted_by,
    submittedByName: r.submitted_by_name,
    submittedAt: r.submitted_at,
    status: r.status,
    topic: r.topic ?? undefined,
  };
}
