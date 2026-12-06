// The LocalAdapter's backend: an IndexedDB database that plays the part of Postgres + Storage.
// It is seeded with the test company on first run and enforces the same rules as the SQL schema
// (unique idempotency keys, access by role/project/division, optimistic version checks).

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { RoleTileMatrix } from "../../access";
import type { PackedBlob } from "../../idb-blob";
import type { CorrectiveAction, Division, Employee, LibraryDocument, Project, Submission, SubmissionVersion, ToolboxTopic } from "../types";

export interface Credential {
  email: string;
  employeeId: string;
  /** null hash means the account still uses the shared test password. */
  salt: string | null;
  hash: string | null;
}

export interface ResetToken {
  token: string;
  email: string;
  expiresAt: number;
}

export interface Receipt {
  idempotencyKey: string;
  serverId: string;
  at: string;
}

interface ServerSchema extends DBSchema {
  meta: { key: string; value: unknown };
  employees: { key: string; value: Employee };
  divisions: { key: string; value: Division };
  projects: { key: string; value: Project };
  topics: { key: string; value: ToolboxTopic };
  documents: { key: string; value: LibraryDocument };
  docBlobs: { key: string; value: Blob | PackedBlob };
  submissions: { key: string; value: Submission; indexes: { byIdem: string; byProject: string; byDate: string } };
  versions: { key: string; value: SubmissionVersion; indexes: { bySubmission: string } };
  actions: { key: string; value: CorrectiveAction; indexes: { bySubmission: string; byOwner: string } };
  media: { key: string; value: { id: string; blob: Blob | PackedBlob; name: string; mimeType: string } };
  credentials: { key: string; value: Credential };
  resetTokens: { key: string; value: ResetToken };
  receipts: { key: string; value: Receipt };
}

export const SERVER_DB = "halvard-server";
export type ServerDb = IDBPDatabase<ServerSchema>;
let dbp: Promise<ServerDb> | null = null;

export function serverDb() {
  dbp ??= openDB<ServerSchema>(SERVER_DB, 2, {
    upgrade(db, oldVersion) {
      if (oldVersion < 2) {
        // v2: corrective actions as their own records.
        const actions = db.createObjectStore("actions", { keyPath: "id" });
        actions.createIndex("bySubmission", "submissionId");
        actions.createIndex("byOwner", "ownerId");
      }
      if (oldVersion >= 1) return;
      db.createObjectStore("meta");
      db.createObjectStore("employees", { keyPath: "id" });
      db.createObjectStore("divisions", { keyPath: "id" });
      db.createObjectStore("projects", { keyPath: "id" });
      db.createObjectStore("topics", { keyPath: "id" });
      db.createObjectStore("documents", { keyPath: "id" });
      db.createObjectStore("docBlobs");
      const subs = db.createObjectStore("submissions", { keyPath: "id" });
      subs.createIndex("byIdem", "idempotencyKey", { unique: true });
      subs.createIndex("byProject", "projectId");
      subs.createIndex("byDate", "formDate");
      const versions = db.createObjectStore("versions", { keyPath: "id" });
      versions.createIndex("bySubmission", "submissionId");
      db.createObjectStore("media", { keyPath: "id" });
      db.createObjectStore("credentials", { keyPath: "email" });
      db.createObjectStore("resetTokens", { keyPath: "token" });
      db.createObjectStore("receipts", { keyPath: "idempotencyKey" });
    },
    blocking() {
      // Another tab wants to delete or upgrade (reset test data). Let it.
      void dbp?.then((d) => d.close());
      dbp = null;
    },
  });
  return dbp;
}

export function resetServerDbHandle() {
  dbp = null;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await serverDb()).get("meta", key)) as T | undefined;
}

export async function setMeta(key: string, value: unknown) {
  await (await serverDb()).put("meta", value, key);
}

export type { RoleTileMatrix };
