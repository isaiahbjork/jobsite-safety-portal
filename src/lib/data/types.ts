// Domain model shared by the UI, both data adapters and the Supabase schema.
// Field names mirror the Postgres columns (camelCase here, snake_case in SQL).

export const ROLES = [
  "employee",
  "foreman",
  "superintendent",
  "project_engineer",
  "project_manager",
  "division_manager",
  "payroll",
  "accounting",
  "hr",
  "admin",
] as const;
export type Role = (typeof ROLES)[number];

export const TILES = [
  "forms",
  "toolbox",
  "incident",
  "library",
  "my_forms",
  "records",
  "people",
  "projects",
  "library_admin",
] as const;
export type Tile = (typeof TILES)[number];

export interface Division {
  id: string;
  code: string;
  name: string;
  managerId: string | null;
}

export interface AccessOverrides {
  /** Tiles granted on top of the role defaults. */
  extraTiles: Tile[];
  /** Tiles removed from the role defaults. */
  removedTiles: Tile[];
  /** Projects this person can see without being assigned to them. */
  projectIds: string[];
  /** Whole divisions this person can see. */
  divisionIds: string[];
}

export interface Employee {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  title: string;
  trade?: string;
  roles: Role[];
  divisionId: string | null;
  active: boolean;
  hiredOn: string;
  access: AccessOverrides;
}

export type ProjectStatus = "preconstruction" | "active" | "on_hold" | "closed";

export interface Address {
  line1: string;
  city: string;
  state: string;
  zip: string;
}

export interface Project {
  id: string;
  number: string;
  name: string;
  client: string;
  address: Address;
  gps: { lat: number; lng: number };
  divisionId: string;
  pmId: string | null;
  superintendentId: string | null;
  personnelIds: string[];
  startDate: string;
  endDate: string | null;
  status: ProjectStatus;
  nearestHospital?: string;
  musterPoint?: string;
}

export const DOC_CATEGORIES = ["manual", "sds", "policy", "emergency", "training"] as const;
export type DocCategory = (typeof DOC_CATEGORIES)[number];

export interface LibraryDocument {
  id: string;
  title: string;
  category: DocCategory;
  description: string;
  fileName: string;
  mimeType: string;
  size: number;
  version: number;
  sortOrder: number;
  updatedAt: string;
  updatedBy: string;
  /** Static URL (seeded files) or blob key in storage. */
  source: { kind: "url"; url: string } | { kind: "blob"; key: string };
  history: { version: number; fileName: string; updatedAt: string; updatedBy: string }[];
}

export interface ToolboxTopic {
  id: string;
  title: string;
  category: string;
  summary: string;
  points: string[];
  active: boolean;
  updatedAt: string;
}

export interface Stroke {
  points: [number, number, number][]; // x, y, t (ms)
}

export interface Signature {
  id: string;
  slot: string;
  signerId: string | null;
  signerName: string;
  signerRole: string;
  signedAt: string;
  strokes: Stroke[];
  width: number;
  height: number;
  /** PNG data URL, rendered from the strokes on the signing device. */
  image?: string;
  /** "typed": the signer typed their name and ticked the attestation instead of drawing (keyboard and screen-reader users). */
  method?: "drawn" | "typed";
  valid: boolean;
  invalidatedAt?: string;
  invalidatedBy?: string;
  invalidatedReason?: string;
}

export interface Attachment {
  id: string;
  fieldId: string;
  kind: "photo" | "file";
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  caption?: string;
  takenAt: string;
}

export interface WeatherReading {
  tempF: number | null;
  code: number | null;
  description: string;
  windMph: number | null;
  humidity: number | null;
  observedAt: string;
  source: "live" | "cached" | "manual" | "unavailable";
}

export interface GpsReading {
  lat: number;
  lng: number;
  accuracyM: number | null;
  capturedAt: string;
  source: "device" | "project";
}

/** Values captured by the system when a form is started. Never user-editable. */
export interface FormContext {
  employee: { id: string; name: string; number: string; title: string };
  project: { id: string; number: string; name: string; address: string; divisionId: string; superintendent: string; pm: string };
  startedAt: string;
  gps: GpsReading | null;
  weather: WeatherReading | null;
}

export type FormValues = Record<string, unknown>;

export type CompletionStatus = "complete" | "needs_signatures";

export interface Submission {
  id: string;
  idempotencyKey: string;
  templateId: string;
  templateVersion: number;
  projectId: string;
  divisionId: string;
  submittedBy: string;
  submittedByName: string;
  formDate: string; // YYYY-MM-DD, local to the jobsite
  startedAt: string;
  submittedAt: string; // set by the server/system, never edited
  values: FormValues;
  signatures: Signature[];
  attachments: Attachment[];
  context: FormContext;
  status: CompletionStatus;
  version: number;
  revisedAt: string | null;
  revisedBy: string | null;
  revisedByName: string | null;
}

export interface FieldChange {
  fieldId: string;
  label: string;
  section: string;
  before: string;
  after: string;
}

/**
 * A history entry. "edit" entries are versions: the content changed (the original submission is version 1).
 * "signature" entries are signatures added to a version (an approval, a re-signing): the content didn't change,
 * so they carry the version they signed and never bump it.
 */
export interface SubmissionVersion {
  id: string;
  submissionId: string;
  version: number;
  kind?: "edit" | "signature";
  values: FormValues;
  signatures: Signature[];
  attachments: Attachment[];
  editedBy: string;
  editedByName: string;
  editedAt: string;
  reason: string;
  changes: FieldChange[];
  invalidatedSignatureIds: string[];
}

export interface Draft {
  id: string;
  templateId: string;
  projectId: string;
  values: FormValues;
  signatures: Signature[];
  attachments: Attachment[];
  context: FormContext;
  startedAt: string;
  updatedAt: string;
  /** Employee who owns the draft on this device. Drafts are private to them. */
  ownerId?: string;
  /** "editing" until submitted; "queued" once it sits in the outbox. */
  state: "editing" | "queued";
  /** Opened but nothing entered yet: kept out of the draft lists, and dropped when the person backs out. */
  untouched?: boolean;
  /** Set when the draft is a revision of a submitted form. */
  revisionOf?: { submissionId: string; baseVersion: number };
}

export interface Session {
  employeeId: string;
  signedInAt: string;
}

export interface RecordQuery {
  projectIds?: string[];
  divisionIds?: string[];
  templateIds?: string[];
  employeeIds?: string[];
  from?: string;
  to?: string;
  status?: CompletionStatus[];
  revised?: "original" | "revised";
  text?: string;
}

/**
 * A corrective action: its own record, created from a row of an inspection's corrective-action table when the
 * inspection is filed. Working and closing it never touches the inspection, so the inspector's signature stands.
 */
export interface CorrectiveAction {
  /** "<submission id>.<row id>" */
  id: string;
  submissionId: string;
  rowId: string;
  templateId: string;
  formDate: string;
  projectId: string;
  projectNumber: string;
  projectName: string;
  divisionId: string;
  /** The checklist item it came from ("field.item"), when it was raised by an item marked at risk. */
  itemKey: string | null;
  issue: string;
  /** The inspector's note on the item and the photos taken of it. */
  note: string;
  photos: Attachment[];
  ownerId: string | null;
  due: string | null;
  status: "open" | "closed";
  createdAt: string;
  createdBy: string;
  createdByName: string;
  closedAt: string | null;
  closedBy: string | null;
  closedByName: string | null;
  closeNote: string | null;
  closePhotos: Attachment[];
}

export interface ActionQuery {
  status?: CorrectiveAction["status"];
  ownerIds?: string[];
  projectIds?: string[];
  submissionIds?: string[];
}

/**
 * What happened on a project, without the record itself: who filed the Daily Report and the toolbox talk.
 * Anyone on the project can see this much, so every role's home tells the same story about the same job.
 */
export interface ProjectActivity {
  id: string;
  projectId: string;
  templateId: "daily-report" | "toolbox-talk";
  formDate: string;
  submittedBy: string;
  submittedByName: string;
  submittedAt: string;
  status: CompletionStatus;
  /** Toolbox talks: the topic id. */
  topic?: string;
}
