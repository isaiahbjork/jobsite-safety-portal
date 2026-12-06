// LocalAdapter: the whole backend in the browser, for the live site and for tests.
// Same interface and same rules as SupabaseAdapter; documented differences are in the README.

import { DEFAULT_ROLE_TILES, canAccessProject, canReviseRecords, hasTile, type RoleTileMatrix } from "../../access";
import { completionStatus, diffValues, firstSignerError, invalidateSignatures, isApproval, syncActions, validate, voidRemovedCrew, type RosterEntry } from "../../forms/engine";
import { findTemplate } from "../../forms/templates";
import { NetworkError, RejectedError, type OutboxItem, type PushResult } from "../../sync/engine";
import type { ActionClosePayload, DataAdapter, Directory, MediaSource, ResetEmail, RevisionPayload, SignaturePayload, SubmissionPayload } from "../adapter";
import { kv } from "../../device/db";
import { packBlob, unpackBlob } from "../../idb-blob";
import { COMPANY, DIVISIONS, EMPLOYEES, PROJECTS, TEST_PASSWORD, TOPICS } from "../seed-directory";
import { generateRecords } from "../seed-records";
import LIBRARY from "../library.json";
import type { ActionQuery, CorrectiveAction, Division, Employee, LibraryDocument, Project, ProjectActivity, RecordQuery, Submission, SubmissionVersion, ToolboxTopic } from "../types";
import { getMeta, serverDb, setMeta, SERVER_DB, resetServerDbHandle, type ServerDb } from "./server-db";

export const SEED_VERSION = 13;
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export interface LocalAdapterOptions {
  /** Check the network before a push. The browser build pings a static file the service worker never caches. */
  ping?: () => Promise<void>;
  /** Simulated server latency so sync states are visible. */
  latencyMs?: number;
  today?: () => Date;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function defaultPing() {
  if (typeof navigator !== "undefined" && !navigator.onLine) throw new NetworkError("Offline");
  try {
    const res = await fetch(`${BASE}/ping.txt?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new NetworkError(`Server unavailable (${res.status})`);
  } catch (e) {
    if (e instanceof NetworkError) throw e;
    throw new NetworkError("No connection");
  }
}

async function hashPassword(password: string, salt: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 60_000 }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

function randomToken() {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);
}

function seedDocuments(): LibraryDocument[] {
  return (LIBRARY as { id: string; title: string; category: LibraryDocument["category"]; description: string; file: string; pages: number; updated: string; size?: number }[]).map((d, i) => ({
    id: d.id,
    title: d.title,
    category: d.category,
    description: d.description,
    fileName: d.file,
    mimeType: "application/pdf",
    size: d.size ?? 0,
    version: d.id === "doc-safety-manual" ? 3 : 1,
    sortOrder: i,
    updatedAt: d.updated,
    updatedBy: "emp-rachel-kim",
    source: { kind: "url", url: `${BASE}/library/${d.file}` },
    history:
      d.id === "doc-safety-manual"
        ? [
            { version: 1, fileName: "safety-manual-2024.pdf", updatedAt: "2024-01-08T16:00:00Z", updatedBy: "emp-rachel-kim" },
            { version: 2, fileName: "safety-manual-2025.pdf", updatedAt: "2025-01-13T16:00:00Z", updatedBy: "emp-rachel-kim" },
          ]
        : [],
  }));
}

export class LocalAdapter implements DataAdapter {
  readonly kind = "local" as const;
  private ready: Promise<ServerDb> | null = null;
  private opts: Required<LocalAdapterOptions>;

  constructor(opts: LocalAdapterOptions = {}) {
    this.opts = { ping: opts.ping ?? defaultPing, latencyMs: opts.latencyMs ?? 650, today: opts.today ?? (() => new Date()) };
  }

  /* ---------- seeding ---------- */

  private db() {
    this.ready ??= (async () => {
      const db = await serverDb();
      if ((await getMeta<number>("seedVersion")) !== SEED_VERSION) await this.seed(db);
      return db;
    })();
    return this.ready;
  }

  private async seed(db: ServerDb) {
    const stores = ["employees", "divisions", "projects", "topics", "documents", "docBlobs", "submissions", "versions", "actions", "media", "credentials", "resetTokens", "receipts", "meta"] as const;
    const tx = db.transaction([...stores], "readwrite");
    for (const s of stores) await tx.objectStore(s).clear();
    for (const e of EMPLOYEES) await tx.objectStore("employees").put(structuredClone(e));
    for (const d of DIVISIONS) await tx.objectStore("divisions").put(structuredClone(d));
    for (const p of PROJECTS) await tx.objectStore("projects").put(structuredClone(p));
    for (const t of TOPICS) await tx.objectStore("topics").put(structuredClone(t));
    for (const d of seedDocuments()) await tx.objectStore("documents").put(d);
    for (const e of EMPLOYEES) await tx.objectStore("credentials").put({ email: e.email, employeeId: e.id, salt: null, hash: null });
    const { submissions, versions, actions } = generateRecords(EMPLOYEES, PROJECTS, { today: this.opts.today() });
    const subs = tx.objectStore("submissions");
    for (const s of submissions) void subs.put(s);
    const vers = tx.objectStore("versions");
    for (const v of versions) void vers.put(v);
    const acts = tx.objectStore("actions");
    for (const a of actions) void acts.put(a);
    await tx.objectStore("meta").put(DEFAULT_ROLE_TILES, "roleTiles");
    await tx.objectStore("meta").put(SEED_VERSION, "seedVersion");
    await tx.objectStore("meta").put(new Date().toISOString(), "seededAt");
    await tx.done;
  }

  async resetTestData() {
    const db = await serverDb();
    db.close();
    resetServerDbHandle();
    this.ready = null;
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(SERVER_DB);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    await kv.delete("session");
  }

  /* ---------- auth ---------- */

  private async me(): Promise<Employee | null> {
    const session = await kv.get<{ employeeId: string }>("session");
    if (!session) return null;
    const db = await this.db();
    const e = await db.get("employees", session.employeeId);
    return e && e.active ? e : null;
  }

  private async requireMe() {
    const me = await this.me();
    if (!me) throw new RejectedError("Your session has ended. Sign in again.");
    return me;
  }

  currentUser() {
    return this.me();
  }

  async signIn(email: string, password: string) {
    const db = await this.db();
    const cred = await db.get("credentials", email.trim().toLowerCase());
    const fail = new Error("That email and password don’t match.");
    if (!cred) throw fail;
    const ok = cred.hash && cred.salt ? (await hashPassword(password, cred.salt)) === cred.hash : password === TEST_PASSWORD;
    if (!ok) throw fail;
    return this.signInAs(cred.employeeId);
  }

  async signInAs(employeeId: string) {
    const db = await this.db();
    const e = await db.get("employees", employeeId);
    if (!e) throw new Error("Unknown account");
    if (!e.active) throw new Error("This account is turned off. Ask an administrator.");
    await kv.set("session", { employeeId, signedInAt: new Date().toISOString() });
    return e;
  }

  async signOut() {
    await kv.delete("session");
  }

  async requestPasswordReset(email: string, redirectTo: string): Promise<ResetEmail | null> {
    const db = await this.db();
    const address = email.trim().toLowerCase();
    const cred = await db.get("credentials", address);
    if (!cred) return null; // the UI says the same thing either way
    const token = randomToken();
    await db.put("resetTokens", { token, email: address, expiresAt: Date.now() + 30 * 60_000 });
    const emp = await db.get("employees", cred.employeeId);
    const link = `${redirectTo}?token=${encodeURIComponent(token)}`;
    return {
      to: address,
      subject: `Reset your ${COMPANY.app} password`,
      body: `Hi ${emp?.firstName ?? "there"},\n\nSomeone asked to reset the password for your ${COMPANY.app} account. Use the link below within 30 minutes. If it wasn’t you, ignore this email; your password stays the same.`,
      link,
      sentAt: new Date().toISOString(),
    };
  }

  async checkResetToken(token: string) {
    const db = await this.db();
    const t = await db.get("resetTokens", token);
    if (!t || t.expiresAt < Date.now()) return null;
    return { email: t.email };
  }

  async completePasswordReset(token: string, password: string) {
    if (password.length < 8) throw new Error("Use at least 8 characters.");
    const db = await this.db();
    const t = await db.get("resetTokens", token);
    if (!t || t.expiresAt < Date.now()) throw new Error("This link has expired. Request a new one.");
    const cred = await db.get("credentials", t.email);
    if (!cred) throw new Error("Account not found.");
    const salt = randomToken();
    await db.put("credentials", { ...cred, salt, hash: await hashPassword(password, salt) });
    await db.delete("resetTokens", token);
  }

  /* ---------- directory ---------- */

  private async managedDivisions(me: Employee) {
    const db = await this.db();
    return (await db.getAll("divisions")).filter((d) => d.managerId === me.id).map((d) => d.id);
  }

  async loadDirectory(): Promise<Directory> {
    const db = await this.db();
    const me = await this.me();
    const [employees, divisions, allProjects, topics, roleTiles] = await Promise.all([
      db.getAll("employees"),
      db.getAll("divisions"),
      db.getAll("projects"),
      db.getAll("topics"),
      getMeta<RoleTileMatrix>("roleTiles"),
    ]);
    const matrix = roleTiles ?? DEFAULT_ROLE_TILES;
    let projects = allProjects;
    if (me && !hasTile(me, "projects", matrix) && !hasTile(me, "people", matrix)) {
      const managed = divisions.filter((d) => d.managerId === me.id).map((d) => d.id);
      projects = allProjects.filter((p) => canAccessProject(me, p, managed));
    }
    projects.sort((a, b) => b.number.localeCompare(a.number));
    employees.sort((a, b) => a.lastName.localeCompare(b.lastName));
    return { employees, divisions, projects, topics, roleTiles: matrix };
  }

  private async requireTile(tile: Parameters<typeof hasTile>[1]) {
    const me = await this.requireMe();
    const matrix = (await getMeta<RoleTileMatrix>("roleTiles")) ?? DEFAULT_ROLE_TILES;
    if (!hasTile(me, tile, matrix)) throw new RejectedError("You don’t have access to do that.");
    return me;
  }

  async saveEmployee(e: Employee) {
    await this.requireTile("people");
    const db = await this.db();
    const prev = await db.get("employees", e.id);
    await db.put("employees", e);
    if (!prev || prev.email !== e.email) {
      // New person, or a changed email: move the login over and keep any password they set.
      const old = prev ? await db.get("credentials", prev.email) : undefined;
      if (prev) await db.delete("credentials", prev.email);
      await db.put("credentials", { email: e.email, employeeId: e.id, salt: old?.salt ?? null, hash: old?.hash ?? null });
    }
    return e;
  }

  async saveDivision(d: Division) {
    await this.requireTile("projects");
    await (await this.db()).put("divisions", d);
    return d;
  }

  async deleteDivision(id: string) {
    await this.requireTile("projects");
    const db = await this.db();
    const used = (await db.getAll("projects")).some((p) => p.divisionId === id);
    if (used) throw new RejectedError("Move this division’s projects first.");
    await db.delete("divisions", id);
  }

  async saveProject(p: Project) {
    await this.requireTile("projects");
    await (await this.db()).put("projects", p);
    return p;
  }

  async saveRoleTiles(m: RoleTileMatrix) {
    await this.requireTile("people");
    await setMeta("roleTiles", m);
  }

  async saveTopic(t: ToolboxTopic) {
    await this.requireTile("library_admin");
    await (await this.db()).put("topics", t);
    return t;
  }

  async deleteTopic(id: string) {
    await this.requireTile("library_admin");
    await (await this.db()).delete("topics", id);
  }

  /* ---------- library ---------- */

  async listDocuments() {
    const db = await this.db();
    return (await db.getAll("documents")).sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async uploadDocument(meta: Parameters<DataAdapter["uploadDocument"]>[0], file: File) {
    const me = await this.requireTile("library_admin");
    const packed = await packBlob(file);
    const db = await this.db();
    const id = `doc-${crypto.randomUUID().slice(0, 8)}`;
    const key = `${id}-v1`;
    await db.put("docBlobs", packed, key);
    const doc: LibraryDocument = {
      ...meta,
      id,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      version: 1,
      updatedAt: new Date().toISOString(),
      updatedBy: me.id,
      source: { kind: "blob", key },
      history: [],
    };
    await db.put("documents", doc);
    return doc;
  }

  async replaceDocument(id: string, file: File) {
    const me = await this.requireTile("library_admin");
    const db = await this.db();
    const doc = await db.get("documents", id);
    if (!doc) throw new Error("Document not found");
    const version = doc.version + 1;
    const key = `${id}-v${version}`;
    await db.put("docBlobs", await packBlob(file), key);
    const next: LibraryDocument = {
      ...doc,
      fileName: file.name,
      mimeType: file.type || doc.mimeType,
      size: file.size,
      version,
      updatedAt: new Date().toISOString(),
      updatedBy: me.id,
      source: { kind: "blob", key },
      history: [...doc.history, { version: doc.version, fileName: doc.fileName, updatedAt: doc.updatedAt, updatedBy: doc.updatedBy }],
    };
    await db.put("documents", next);
    return next;
  }

  async updateDocument(id: string, patch: Parameters<DataAdapter["updateDocument"]>[1]) {
    await this.requireTile("library_admin");
    const db = await this.db();
    const doc = await db.get("documents", id);
    if (!doc) throw new Error("Document not found");
    const next = { ...doc, ...patch };
    await db.put("documents", next);
    return next;
  }

  async deleteDocument(id: string) {
    await this.requireTile("library_admin");
    const db = await this.db();
    const doc = await db.get("documents", id);
    if (doc?.source.kind === "blob") await db.delete("docBlobs", doc.source.key);
    await db.delete("documents", id);
  }

  async documentBlob(doc: LibraryDocument) {
    if (doc.source.kind === "url") {
      const res = await fetch(doc.source.url);
      if (!res.ok) throw new Error("Couldn’t download the file");
      return res.blob();
    }
    const blob = unpackBlob(await (await this.db()).get("docBlobs", doc.source.key));
    if (!blob) throw new Error("File missing");
    return blob;
  }

  /* ---------- records ---------- */

  /** Mirrors the submissions RLS policy: own forms always; others with the Records tile on visible projects. */
  private async visibleFilter() {
    const me = await this.requireMe();
    const db = await this.db();
    const matrix = (await getMeta<RoleTileMatrix>("roleTiles")) ?? DEFAULT_ROLE_TILES;
    const projects = new Map((await db.getAll("projects")).map((p) => [p.id, p]));
    const managed = await this.managedDivisions(me);
    const records = hasTile(me, "records", matrix);
    return (s: Submission) => {
      if (s.submittedBy === me.id) return true;
      if (!records) return false;
      const p = projects.get(s.projectId);
      return Boolean(p && canAccessProject(me, p, managed));
    };
  }

  async listSubmissions(q: RecordQuery = {}) {
    const db = await this.db();
    const visible = await this.visibleFilter();
    let rows = (await db.getAll("submissions")).filter(visible);
    if (q.projectIds?.length) rows = rows.filter((s) => q.projectIds!.includes(s.projectId));
    if (q.divisionIds?.length) rows = rows.filter((s) => q.divisionIds!.includes(s.divisionId));
    if (q.templateIds?.length) rows = rows.filter((s) => q.templateIds!.includes(s.templateId));
    if (q.employeeIds?.length) rows = rows.filter((s) => q.employeeIds!.includes(s.submittedBy));
    if (q.from) rows = rows.filter((s) => s.formDate >= q.from!);
    if (q.to) rows = rows.filter((s) => s.formDate <= q.to!);
    if (q.status?.length) rows = rows.filter((s) => q.status!.includes(s.status));
    if (q.revised === "revised") rows = rows.filter((s) => s.version > 1);
    if (q.revised === "original") rows = rows.filter((s) => s.version === 1);
    if (q.text?.trim()) {
      // Matches what Supabase's search_text holds: project, person, form, id, everything written on the form,
      // the names of the crew ticked on it and of everyone who signed.
      const needle = q.text.trim().toLowerCase();
      const names = new Map((await db.getAll("employees")).map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
      const idPattern = /"([a-z][\w-]+)"/g;
      rows = rows.filter((s) => {
        const values = JSON.stringify(s.values);
        const crew = [...values.matchAll(idPattern)].map((m) => names.get(m[1])).filter(Boolean).join(" ");
        const hay = [s.context.project.name, s.context.project.number, s.submittedByName, findTemplate(s.templateId)?.name ?? "", s.id, values, crew, s.signatures.map((g) => g.signerName).join(" ")]
          .join(" ")
          .toLowerCase();
        return hay.includes(needle);
      });
    }
    return rows.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  async getSubmission(id: string) {
    const db = await this.db();
    const s = await db.get("submissions", id);
    if (!s) return null;
    return (await this.visibleFilter())(s) ? s : null;
  }

  async listVersions(submissionId: string) {
    const s = await this.getSubmission(submissionId);
    if (!s) return [];
    const db = await this.db();
    return (await db.getAllFromIndex("versions", "bySubmission", submissionId)).sort((a, b) => a.version - b.version || a.editedAt.localeCompare(b.editedAt));
  }

  async mediaBlob(id: string) {
    const m = await (await this.db()).get("media", id);
    return unpackBlob(m?.blob);
  }

  /* ---------- corrective actions ---------- */

  /** Mirrors corrective_actions RLS: the person it's assigned to, or anyone who can see the inspection. */
  async listActions(q: ActionQuery = {}) {
    const me = await this.requireMe();
    const db = await this.db();
    const visible = await this.visibleFilter();
    const subs = new Map((await db.getAll("submissions")).map((s) => [s.id, s]));
    let rows = (await db.getAll("actions")).filter((a) => a.ownerId === me.id || (subs.has(a.submissionId) && visible(subs.get(a.submissionId)!)));
    if (q.status) rows = rows.filter((a) => a.status === q.status);
    if (q.ownerIds?.length) rows = rows.filter((a) => !!a.ownerId && q.ownerIds!.includes(a.ownerId));
    if (q.projectIds?.length) rows = rows.filter((a) => q.projectIds!.includes(a.projectId));
    if (q.submissionIds?.length) rows = rows.filter((a) => q.submissionIds!.includes(a.submissionId));
    return rows.sort((a, b) => (a.status === b.status ? String(a.due ?? "9").localeCompare(String(b.due ?? "9")) || a.createdAt.localeCompare(b.createdAt) : a.status === "open" ? -1 : 1));
  }

  /** Daily Reports and toolbox talks on every project this person can see (no Records tile needed, no contents). */
  async projectActivity(since: string): Promise<ProjectActivity[]> {
    const me = await this.requireMe();
    const db = await this.db();
    const managed = await this.managedDivisions(me);
    const projects = (await db.getAll("projects")).filter((p) => canAccessProject(me, p, managed));
    const ids = new Set(projects.map((p) => p.id));
    return (await db.getAll("submissions"))
      .filter((s) => ids.has(s.projectId) && s.formDate >= since && (s.templateId === "daily-report" || s.templateId === "toolbox-talk"))
      .map((s) => ({
        id: s.id,
        projectId: s.projectId,
        templateId: s.templateId as ProjectActivity["templateId"],
        formDate: s.formDate,
        submittedBy: s.submittedBy,
        submittedByName: s.submittedByName,
        submittedAt: s.submittedAt,
        status: s.status,
        topic: s.templateId === "toolbox-talk" ? String(s.values.topic ?? "") : undefined,
      }))
      .sort((a, b) => b.formDate.localeCompare(a.formDate) || b.submittedAt.localeCompare(a.submittedAt));
  }

  /** Bring an inspection's corrective actions in step with its table (on submit and on every revision). */
  private async syncActionsFor(s: Submission, actor: Employee, now: string) {
    const template = findTemplate(s.templateId);
    if (!template) return;
    const db = await this.db();
    const existing = await db.getAllFromIndex("actions", "bySubmission", s.id);
    const { upsert, remove } = syncActions(template, s, existing, now, { id: actor.id, name: `${actor.firstName} ${actor.lastName}` });
    const tx = db.transaction("actions", "readwrite");
    for (const a of upsert) await tx.store.put(a);
    for (const id of remove) await tx.store.delete(id);
    await tx.done;
  }

  /* ---------- sync ---------- */

  private async upload(ids: string[], media: MediaSource) {
    const db = await this.db();
    for (const id of ids) {
      if (await db.get("media", id)) continue; // already uploaded on an earlier attempt
      const blob = await media.get(id);
      if (!blob) continue;
      await db.put("media", { id, blob: await packBlob(blob), name: id, mimeType: blob.type });
    }
  }

  async push(item: OutboxItem, media: MediaSource): Promise<PushResult> {
    await this.opts.ping();
    if (this.opts.latencyMs) await sleep(this.opts.latencyMs);
    const db = await this.db();
    const receipt = await db.get("receipts", item.idempotencyKey);
    if (receipt) return { serverId: receipt.serverId, duplicate: true };

    if (item.kind === "submission") return this.pushSubmission(item as OutboxItem<SubmissionPayload>, media);
    if (item.kind === "revision") return this.pushRevision(item as OutboxItem<RevisionPayload>, media);
    if (item.kind === "action") return this.pushActionClose(item as OutboxItem<ActionClosePayload>, media);
    return this.pushSignatures(item as OutboxItem<SignaturePayload>);
  }

  private async pushSubmission(item: OutboxItem<SubmissionPayload>, media: MediaSource): Promise<PushResult> {
    const me = await this.requireMe();
    const db = await this.db();
    const { submission } = item.payload;
    const existing = await db.getFromIndex("submissions", "byIdem", item.idempotencyKey);
    if (existing) return { serverId: existing.id, duplicate: true };

    const template = findTemplate(submission.templateId);
    if (!template) throw new RejectedError("Unknown form type");
    const project = await db.get("projects", submission.projectId);
    if (!project) throw new RejectedError("Project not found");
    if (project.status === "closed") throw new RejectedError("Project is closed");
    if (submission.submittedBy !== me.id) throw new RejectedError("Signed in as someone else");
    const managed = await this.managedDivisions(me);
    if (!canAccessProject(me, project, managed)) throw new RejectedError("You’re not assigned to this project");
    const check = validate(template, submission.values, submission.signatures, { submitterId: submission.submittedBy });
    if (!check.valid) throw new RejectedError("Form is incomplete");
    const signerErr = firstSignerError(template, submission.signatures, { submittedBy: me.id, actorId: me.id, values: submission.values, project, roster: await this.roster() });
    if (signerErr) throw new RejectedError(signerErr);
    if (template.onePerProjectDay) {
      const same = (await db.getAll("submissions")).find((x) => x.templateId === template.id && x.projectId === submission.projectId && x.formDate === submission.formDate);
      if (same) throw new RejectedError(`${same.submittedByName} already filed the ${template.name} for ${project.number} on ${submission.formDate}. Revise that one instead.`);
    }

    await this.upload(item.payload.mediaIds, media);
    const now = new Date().toISOString();
    const row: Submission = {
      ...submission,
      idempotencyKey: item.idempotencyKey,
      submittedAt: now,
      status: completionStatus(template, submission.signatures, submission.values),
      version: 1,
      revisedAt: null,
      revisedBy: null,
      revisedByName: null,
    };
    const tx = db.transaction(["submissions", "versions", "receipts"], "readwrite");
    await tx.objectStore("submissions").add(row); // unique byIdem index rejects a second copy
    await tx.objectStore("versions").put({
      id: `${row.id}-v1`,
      submissionId: row.id,
      version: 1,
      values: row.values,
      signatures: row.signatures,
      attachments: row.attachments,
      editedBy: row.submittedBy,
      editedByName: row.submittedByName,
      editedAt: now,
      reason: "Original submission",
      changes: [],
      invalidatedSignatureIds: [],
    });
    await tx.objectStore("receipts").put({ idempotencyKey: item.idempotencyKey, serverId: row.id, at: now });
    await tx.done;
    await this.syncActionsFor(row, me, now);
    return { serverId: row.id, duplicate: false };
  }

  private async pushRevision(item: OutboxItem<RevisionPayload>, media: MediaSource): Promise<PushResult> {
    const me = await this.requireMe();
    const db = await this.db();
    const p = item.payload;
    const current = await db.get("submissions", p.submissionId);
    if (!current) throw new RejectedError("Form not found");
    if (!(await this.visibleFilter())(current)) throw new RejectedError("You can’t revise this form");
    if (current.version !== p.baseVersion)
      throw new RejectedError(`${current.revisedByName ?? "Someone"} revised this form after you opened it. Reopen it and try again.`);
    const template = findTemplate(current.templateId)!;
    await this.upload(p.mediaIds, media);

    // The server works out what changed and which signatures that voids; it doesn't trust the client's copy.
    const employees = new Map((await db.getAll("employees")).map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
    const topics = new Map((await db.getAll("topics")).map((t) => [t.id, t.title]));
    const changes = diffValues(template, current.values, p.values, {
      employeeName: (id) => employees.get(id) ?? id,
      topicTitle: (id) => topics.get(id) ?? id,
    });
    const now = new Date().toISOString();
    const changed = invalidateSignatures(template, changes, current.signatures, me.id, now);
    // Crew who were unticked lose their sign-in, even when the attendee list sits outside what they attested to.
    const removed = voidRemovedCrew(template, p.values, changed.signatures, me.id, now);
    const afterVoid = removed.signatures;
    const voided = [...changed.voided, ...removed.voided];
    const known = new Set(afterVoid.map((s) => s.id));
    const added = p.signatures.filter((s) => !known.has(s.id) && s.valid);
    const project = await db.get("projects", current.projectId);
    const signerErr = firstSignerError(template, added, { submittedBy: current.submittedBy, actorId: me.id, values: p.values, project, roster: await this.roster() });
    if (signerErr) throw new RejectedError(signerErr);
    const signatures = [...afterVoid, ...added];
    const version = current.version + 1;
    const next: Submission = {
      ...current,
      values: p.values,
      attachments: p.attachments,
      signatures,
      status: completionStatus(template, signatures, p.values),
      version,
      revisedAt: now,
      revisedBy: me.id,
      revisedByName: `${me.firstName} ${me.lastName}`,
    };
    const v: SubmissionVersion = {
      id: `${current.id}-v${version}`,
      submissionId: current.id,
      version,
      values: p.values,
      signatures,
      attachments: p.attachments,
      editedBy: me.id,
      editedByName: next.revisedByName!,
      editedAt: now,
      reason: p.reason,
      changes,
      invalidatedSignatureIds: voided.map((s) => s.id),
    };
    await this.ensureV1(current);
    const tx = db.transaction(["submissions", "versions", "receipts"], "readwrite");
    await tx.objectStore("submissions").put(next);
    await tx.objectStore("versions").put(v);
    await tx.objectStore("receipts").put({ idempotencyKey: item.idempotencyKey, serverId: current.id, at: now });
    await tx.done;
    await this.syncActionsFor(next, me, now);
    return { serverId: current.id, duplicate: false };
  }

  private async pushSignatures(item: OutboxItem<SignaturePayload>): Promise<PushResult> {
    const me = await this.requireMe();
    const db = await this.db();
    const p = item.payload;
    const current = await db.get("submissions", p.submissionId);
    if (!current) throw new RejectedError("Form not found");
    if (!(await this.visibleFilter())(current)) throw new RejectedError("You can’t sign this form");
    const template = findTemplate(current.templateId)!;
    const known = new Set(current.signatures.map((s) => s.id));
    const added = p.signatures.filter((s) => !known.has(s.id));
    const project = await db.get("projects", current.projectId);
    const signerErr = firstSignerError(template, added, { submittedBy: current.submittedBy, actorId: me.id, values: current.values, project, roster: await this.roster() });
    if (signerErr) throw new RejectedError(signerErr);
    // A single-signer slot that already holds a valid signature is closed: no second approval on top of the first.
    const taken = added.find((g) => {
      const slot = template.signatures.find((x) => x.id === g.slot);
      return !!slot && !slot.multiple && slot.who !== "crew" && current.signatures.some((o) => o.slot === g.slot && o.valid);
    });
    if (taken) throw new RejectedError(`“${template.signatures.find((x) => x.id === taken.slot)?.label ?? taken.slot}” is already signed`);
    const signatures = [...current.signatures, ...added];
    const now = new Date().toISOString();
    const version = current.version; // signatures don't change the content, so the version stays
    const labels = [...new Set(added.map((g) => template.signatures.find((x) => x.id === g.slot)!))];
    const approvals = labels.filter(isApproval);
    const resigned = added.some((g) => current.signatures.some((o) => o.slot === g.slot && !o.valid && o.signerId === g.signerId));
    const reason = approvals.length
      ? `Approved (${approvals.map((x) => x.label).join(", ")})`
      : resigned
        ? `Re-signed after version ${current.version}`
        : `Signed: ${labels.map((x) => x.label).join(", ")}`;
    const next: Submission = { ...current, signatures, status: completionStatus(template, signatures, current.values) };
    await this.ensureV1(current);
    const events = (await db.getAllFromIndex("versions", "bySubmission", current.id)).filter((v) => v.kind === "signature").length;
    const tx = db.transaction(["submissions", "versions", "receipts"], "readwrite");
    await tx.objectStore("submissions").put(next);
    await tx.objectStore("versions").put({
      id: `${current.id}-v${version}-s${events + 1}`,
      submissionId: current.id,
      version,
      kind: "signature",
      values: current.values,
      signatures,
      attachments: current.attachments,
      editedBy: me.id,
      editedByName: `${me.firstName} ${me.lastName}`,
      editedAt: now,
      reason,
      changes: [],
      invalidatedSignatureIds: [],
    });
    await tx.objectStore("receipts").put({ idempotencyKey: item.idempotencyKey, serverId: current.id, at: now });
    await tx.done;
    return { serverId: current.id, duplicate: false };
  }

  /** Close a corrective action: a status change on the action, never an edit to the inspection. */
  private async pushActionClose(item: OutboxItem<ActionClosePayload>, media: MediaSource): Promise<PushResult> {
    const me = await this.requireMe();
    const db = await this.db();
    const p = item.payload;
    const a = await db.get("actions", p.actionId);
    if (!a) throw new RejectedError("Corrective action not found");
    const s = await db.get("submissions", a.submissionId);
    const seen = a.ownerId === me.id || (!!s && (await this.visibleFilter())(s));
    if (!seen) throw new RejectedError("Corrective action not found");
    const project = await db.get("projects", a.projectId);
    const managed = await this.managedDivisions(me);
    const canClose = a.ownerId === me.id || (canReviseRecords(me) && !!project && canAccessProject(me, project, managed));
    if (!canClose) throw new RejectedError("Only the person assigned, or the project’s supervisors, can close this action");
    if (a.status === "closed") throw new RejectedError(`${a.closedByName ?? "Someone"} closed this action already`);
    if (!p.note.trim()) throw new RejectedError("Say what was done");
    if (a.photos.length > 0 && p.photos.length === 0) throw new RejectedError("Add an after photo: the inspector photographed this one");
    await this.upload(p.mediaIds, media);
    const now = new Date().toISOString();
    const next: CorrectiveAction = { ...a, status: "closed", closedAt: now, closedBy: me.id, closedByName: `${me.firstName} ${me.lastName}`, closeNote: p.note.trim(), closePhotos: p.photos };
    const tx = db.transaction(["actions", "receipts"], "readwrite");
    await tx.objectStore("actions").put(next);
    await tx.objectStore("receipts").put({ idempotencyKey: item.idempotencyKey, serverId: a.id, at: now });
    await tx.done;
    return { serverId: a.id, duplicate: false };
  }

  /** Everyone on the company roster, for named-worker slots and visitor names. */
  private async roster(): Promise<RosterEntry[]> {
    const db = await this.db();
    return (await db.getAll("employees")).filter((e) => e.active).map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}` }));
  }

  /** Seeded rows that were never revised have no version rows yet; write v1 before the first change. */
  private async ensureV1(s: Submission) {
    const db = await this.db();
    if (await db.get("versions", `${s.id}-v1`)) return;
    await db.put("versions", {
      id: `${s.id}-v1`,
      submissionId: s.id,
      version: 1,
      values: s.values,
      signatures: s.signatures,
      attachments: s.attachments,
      editedBy: s.submittedBy,
      editedByName: s.submittedByName,
      editedAt: s.submittedAt,
      reason: "Original submission",
      changes: [],
      invalidatedSignatureIds: [],
    });
  }
}
