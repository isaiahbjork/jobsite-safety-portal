// One interface for the whole data layer. The UI only talks to this.
// LocalAdapter (IndexedDB, test data) runs the live site; SupabaseAdapter is the production backend.

import type { RoleTileMatrix } from "../access";
import type { OutboxItem, PushResult } from "../sync/engine";
import type {
  ActionQuery,
  CorrectiveAction,
  ProjectActivity,
  Division,
  Employee,
  LibraryDocument,
  Project,
  RecordQuery,
  Signature,
  Submission,
  SubmissionVersion,
  ToolboxTopic,
  Attachment,
  FormValues,
} from "./types";

export interface ResetEmail {
  to: string;
  subject: string;
  body: string;
  link: string;
  sentAt: string;
}

export interface Directory {
  employees: Employee[];
  divisions: Division[];
  projects: Project[];
  topics: ToolboxTopic[];
  roleTiles: RoleTileMatrix;
}

/** What goes up in an outbox item of kind "submission". */
export interface SubmissionPayload {
  submission: Omit<Submission, "submittedAt" | "status" | "version" | "revisedAt" | "revisedBy" | "revisedByName">;
  /** Attachment ids whose blobs live in the device store until uploaded. */
  mediaIds: string[];
}

/** What goes up in an outbox item of kind "revision". */
export interface RevisionPayload {
  submissionId: string;
  baseVersion: number;
  values: FormValues;
  signatures: Signature[];
  attachments: Attachment[];
  reason: string;
  editedBy: string;
  editedByName: string;
  mediaIds: string[];
}

/** Adding signatures (re-signing, a supervisor signing later) without changing any values. */
export interface SignaturePayload {
  submissionId: string;
  signatures: Signature[];
  signedBy: string;
  signedByName: string;
}

/** Closing a corrective action: what was done and the "after" photos. The inspection itself is not touched. */
export interface ActionClosePayload {
  actionId: string;
  submissionId: string;
  note: string;
  photos: Attachment[];
  mediaIds: string[];
  closedBy: string;
  closedByName: string;
}

export interface MediaSource {
  get(id: string): Promise<Blob | null>;
}

export interface DataAdapter {
  readonly kind: "local" | "supabase";

  /* auth */
  currentUser(): Promise<Employee | null>;
  signIn(email: string, password: string): Promise<Employee>;
  /** Test-user picker. Local test data only. */
  signInAs(employeeId: string): Promise<Employee>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string, redirectTo: string): Promise<ResetEmail | null>;
  checkResetToken(token: string): Promise<{ email: string } | null>;
  completePasswordReset(token: string, password: string): Promise<void>;

  /* directory */
  loadDirectory(): Promise<Directory>;
  saveEmployee(e: Employee): Promise<Employee>;
  saveDivision(d: Division): Promise<Division>;
  deleteDivision(id: string): Promise<void>;
  saveProject(p: Project): Promise<Project>;
  saveRoleTiles(m: RoleTileMatrix): Promise<void>;
  saveTopic(t: ToolboxTopic): Promise<ToolboxTopic>;
  deleteTopic(id: string): Promise<void>;

  /* safety library */
  listDocuments(): Promise<LibraryDocument[]>;
  uploadDocument(meta: Omit<LibraryDocument, "id" | "version" | "updatedAt" | "updatedBy" | "source" | "history" | "size" | "mimeType" | "fileName">, file: File): Promise<LibraryDocument>;
  replaceDocument(id: string, file: File): Promise<LibraryDocument>;
  updateDocument(id: string, patch: Partial<Pick<LibraryDocument, "title" | "category" | "description" | "sortOrder">>): Promise<LibraryDocument>;
  deleteDocument(id: string): Promise<void>;
  documentBlob(doc: LibraryDocument): Promise<Blob>;

  /* records (visibility is enforced by the backend: RLS in Supabase, the same rules locally) */
  listSubmissions(q?: RecordQuery): Promise<Submission[]>;
  getSubmission(id: string): Promise<Submission | null>;
  listVersions(submissionId: string): Promise<SubmissionVersion[]>;
  mediaBlob(attachmentId: string): Promise<Blob | null>;

  /* corrective actions: visible to their owner, and to anyone who can see the inspection they came from */
  listActions(q?: ActionQuery): Promise<CorrectiveAction[]>;

  /* Daily Reports and toolbox talks on the projects this person is on, since a date (no record contents) */
  projectActivity(since: string): Promise<ProjectActivity[]>;

  /* sync: push one outbox item; must be idempotent on item.idempotencyKey */
  push(item: OutboxItem, media: MediaSource): Promise<PushResult>;

  /* housekeeping */
  resetTestData?(): Promise<void>;
}
