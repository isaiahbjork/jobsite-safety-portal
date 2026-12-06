// SupabaseAdapter: the production backend. Switched on at build time by NEXT_PUBLIC_SUPABASE_URL and
// NEXT_PUBLIC_SUPABASE_ANON_KEY (see src/lib/data/index.ts and docs/SUPABASE.md).
//
// Reads go straight to tables, filtered by the RLS policies in supabase/migrations. Records are only
// written through the submit_form / revise_submission / add_signatures functions, which are idempotent on
// the outbox item's key. Photos upload first (upsert, so a retry after a dropped response is harmless),
// then the record that references them.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_ROLE_TILES, type RoleTileMatrix } from "../../access";
import { kv } from "../../device/db";
import { diffValues } from "../../forms/engine";
import { findTemplate } from "../../forms/templates";
import { NetworkError, RejectedError, type OutboxItem, type PushResult } from "../../sync/engine";
import type { ActionClosePayload, DataAdapter, Directory, MediaSource, ResetEmail, RevisionPayload, SignaturePayload, SubmissionPayload } from "../adapter";
import type { ActionQuery, CorrectiveAction, Division, Employee, LibraryDocument, Project, ProjectActivity, RecordQuery, Role, Submission, Tile, ToolboxTopic } from "../types";
import {
  toAction,
  toActivity,
  type ActionRow,
  type ActivityRow,
  fromDivision,
  fromEmployee,
  fromProject,
  fromTopic,
  toDivision,
  toDocument,
  toEmployee,
  toProject,
  toSubmission,
  toTopic,
  toVersion,
  type DivisionRow,
  type DocumentRow,
  type EmployeeRow,
  type ProjectRow,
  type SubmissionRow,
  type TopicRow,
  type VersionRow,
} from "./mappers";

const LIBRARY_BUCKET = "library";
const MEDIA_BUCKET = "submission-media";
const ME_CACHE = "supabase:me";

interface ErrorLike {
  message: string;
  code?: string;
  status?: number;
  statusCode?: string | number;
  name?: string;
}

const NETWORKY = /fetch|network|timed? ?out|load failed|connection|offline|ECONN|ENOTFOUND/i;

/** Map a Supabase error to the sync engine's two kinds: retry later, or refused. */
export function classifyError(error: ErrorLike, status?: number): NetworkError | RejectedError {
  const s = Number(status ?? error.status ?? error.statusCode ?? 0);
  if (typeof navigator !== "undefined" && navigator.onLine === false) return new NetworkError("Offline");
  if (s >= 500 || s === 408 || s === 429) return new NetworkError(`Server unavailable (${s})`);
  if (!s && NETWORKY.test(`${error.name ?? ""} ${error.message}`)) return new NetworkError("No connection");
  // PTxxx codes from the record functions already carry a human message (stale revision, closed project…).
  return new RejectedError(error.message || "The server refused this change");
}

type Res<T> = { data: T; error: ErrorLike | null; status?: number };

function check<T>(res: Res<T>): T {
  if (res.error) throw classifyError(res.error, res.status);
  return res.data;
}

/** Await a query; thrown fetch failures become NetworkError. */
async function run<T>(p: PromiseLike<Res<T>>): Promise<T> {
  let res: Res<T>;
  try {
    res = await p;
  } catch (e) {
    throw classifyError(e as ErrorLike);
  }
  return check(res);
}

const EMPLOYEE_COLS =
  "id, auth_user_id, employee_number, first_name, last_name, email, phone, title, trade, roles, division_id, active, hired_on, extra_tiles, removed_tiles, project_grants, division_grants";

export class SupabaseAdapter implements DataAdapter {
  readonly kind = "supabase" as const;
  private sb: SupabaseClient;
  private meCache: Employee | null = null;

  constructor(url: string, anonKey: string) {
    this.sb = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
    });
  }

  /* ---------- auth ---------- */

  private async employeeForAuth(authId: string): Promise<Employee | null> {
    const row = await run(this.sb.from("employees").select(EMPLOYEE_COLS).eq("auth_user_id", authId).maybeSingle<EmployeeRow>());
    return row ? toEmployee(row) : null;
  }

  async currentUser(): Promise<Employee | null> {
    const { data } = await this.sb.auth.getSession(); // local storage; works offline
    const user = data.session?.user;
    if (!user) return null;
    try {
      const me = await this.employeeForAuth(user.id);
      this.meCache = me && me.active ? me : null;
      if (this.meCache) await kv.set(ME_CACHE, this.meCache);
      else await kv.delete(ME_CACHE);
      return this.meCache;
    } catch (e) {
      // No signal at the jobsite: stay signed in with the last known profile.
      if (e instanceof NetworkError) return (this.meCache ??= (await kv.get<Employee>(ME_CACHE)) ?? null);
      throw e;
    }
  }

  private async requireMe(): Promise<Employee> {
    const me = this.meCache ?? (await this.currentUser());
    if (!me) throw new RejectedError("Your session has ended. Sign in again.");
    return me;
  }

  async signIn(email: string, password: string): Promise<Employee> {
    const { data, error } = await this.sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error || !data.user) {
      if (error && classifyError(error) instanceof NetworkError) throw new Error("No connection. Signing in needs signal the first time.");
      throw new Error("That email and password don’t match.");
    }
    const me = await this.employeeForAuth(data.user.id);
    if (!me || !me.active) {
      await this.sb.auth.signOut();
      throw new Error(me ? "This account is turned off. Ask an administrator." : "This login isn’t linked to an employee yet. Ask an administrator.");
    }
    this.meCache = me;
    await kv.set(ME_CACHE, me);
    return me;
  }

  async signInAs(): Promise<Employee> {
    throw new Error("Test users are only available on the local backend");
  }

  async signOut() {
    this.meCache = null;
    await kv.delete(ME_CACHE);
    await this.sb.auth.signOut();
  }

  /** Supabase sends the email itself, so there's no preview to return. */
  async requestPasswordReset(email: string, redirectTo: string): Promise<ResetEmail | null> {
    // The reset page expects ?token=…; Supabase adds its own ?code=…, exchanged in checkResetToken.
    const sep = redirectTo.includes("?") ? "&" : "?";
    await this.sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${redirectTo}${sep}token=supabase` });
    return null; // same answer whether or not the address exists
  }

  async checkResetToken(): Promise<{ email: string } | null> {
    const code = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("code") : null;
    if (code) await this.sb.auth.exchangeCodeForSession(code).catch(() => undefined);
    const { data } = await this.sb.auth.getSession();
    const email = data.session?.user.email;
    return email ? { email } : null;
  }

  async completePasswordReset(_token: string, password: string) {
    if (password.length < 8) throw new Error("Use at least 8 characters.");
    const { error } = await this.sb.auth.updateUser({ password });
    if (error) throw new Error(error.message);
  }

  /* ---------- directory ---------- */

  async loadDirectory(): Promise<Directory> {
    const [emps, divs, projs, topics, tiles] = await Promise.all([
      run(this.sb.from("employees").select(EMPLOYEE_COLS).order("last_name")),
      run(this.sb.from("divisions").select("id, code, name, manager_id").order("code")),
      run(this.sb.from("projects").select("*, project_personnel(employee_id)").order("number", { ascending: false })),
      run(this.sb.from("toolbox_topics").select("*").order("title")),
      run(this.sb.from("role_tiles").select("role, tiles")),
    ]);
    const roleTiles: RoleTileMatrix = { ...DEFAULT_ROLE_TILES };
    for (const r of tiles as { role: Role; tiles: Tile[] }[]) roleTiles[r.role] = r.tiles;
    return {
      employees: (emps as EmployeeRow[]).map(toEmployee),
      divisions: (divs as DivisionRow[]).map(toDivision),
      projects: (projs as ProjectRow[]).map(toProject),
      topics: (topics as TopicRow[]).map(toTopic),
      roleTiles,
    };
  }

  /** RLS filters writes silently: an empty result means the policy refused. */
  private async write<T>(q: PromiseLike<Res<T[] | null>>, what: string): Promise<T[]> {
    const rows = await run(q);
    if (!rows || rows.length === 0) throw new RejectedError(`You don’t have access to change ${what}.`);
    return rows;
  }

  async saveEmployee(e: Employee) {
    await this.write(this.sb.from("employees").upsert(fromEmployee(e)).select("id"), "people");
    return e;
  }

  async saveDivision(d: Division) {
    await this.write(this.sb.from("divisions").upsert(fromDivision(d)).select("id"), "divisions");
    return d;
  }

  async deleteDivision(id: string) {
    const { count, error } = await this.sb.from("projects").select("id", { count: "exact", head: true }).eq("division_id", id);
    if (error) throw classifyError(error);
    if (count) throw new RejectedError("Move this division’s projects first.");
    await this.write(this.sb.from("divisions").delete().eq("id", id).select("id"), "divisions");
  }

  async saveProject(p: Project) {
    await this.write(this.sb.from("projects").upsert(fromProject(p)).select("id"), "projects");
    // Replace the crew list: drop people no longer on it, add the new ones.
    let del = this.sb.from("project_personnel").delete().eq("project_id", p.id);
    if (p.personnelIds.length) del = del.not("employee_id", "in", `(${p.personnelIds.map((x) => `"${x}"`).join(",")})`);
    await run(del);
    if (p.personnelIds.length)
      await run(this.sb.from("project_personnel").upsert(p.personnelIds.map((employee_id) => ({ project_id: p.id, employee_id })), { ignoreDuplicates: true }));
    return p;
  }

  async saveRoleTiles(m: RoleTileMatrix) {
    const rows = (Object.keys(m) as Role[]).map((role) => ({ role, tiles: m[role] }));
    await this.write(this.sb.from("role_tiles").upsert(rows).select("role"), "role access");
  }

  async saveTopic(t: ToolboxTopic) {
    const rows = await this.write<TopicRow>(this.sb.from("toolbox_topics").upsert(fromTopic(t)).select("*"), "toolbox topics");
    return toTopic(rows[0]);
  }

  async deleteTopic(id: string) {
    await this.write(this.sb.from("toolbox_topics").delete().eq("id", id).select("id"), "toolbox topics");
  }

  /* ---------- library ---------- */

  private async getDocument(id: string): Promise<DocumentRow> {
    const row = await run(
      this.sb.from("library_documents").select("*, library_document_history(version, file_name, updated_at, updated_by, storage_path)").eq("id", id).maybeSingle<DocumentRow>(),
    );
    if (!row) throw new RejectedError("Document not found");
    return row;
  }

  private async storeFile(bucket: string, path: string, file: Blob, contentType: string) {
    let error: ErrorLike | null;
    try {
      ({ error } = await this.sb.storage.from(bucket).upload(path, file, { upsert: true, contentType }));
    } catch (e) {
      throw classifyError(e as ErrorLike);
    }
    if (error) throw classifyError(error);
  }

  async listDocuments() {
    const rows = await run(this.sb.from("library_documents").select("*, library_document_history(version, file_name, updated_at, updated_by)").order("sort_order"));
    return (rows as DocumentRow[]).map(toDocument);
  }

  async uploadDocument(meta: Parameters<DataAdapter["uploadDocument"]>[0], file: File) {
    const me = await this.requireMe();
    const id = `doc-${crypto.randomUUID().slice(0, 8)}`;
    const path = `${id}/v1/${file.name}`;
    const mime = file.type || "application/octet-stream";
    await this.storeFile(LIBRARY_BUCKET, path, file, mime);
    await this.write(
      this.sb
        .from("library_documents")
        .insert({ id, title: meta.title, category: meta.category, description: meta.description, sort_order: meta.sortOrder, file_name: file.name, mime_type: mime, size: file.size, version: 1, storage_path: path, updated_by: me.id })
        .select("id"),
      "the library",
    );
    return toDocument(await this.getDocument(id));
  }

  async replaceDocument(id: string, file: File) {
    const me = await this.requireMe();
    const doc = await this.getDocument(id);
    const version = doc.version + 1;
    const path = `${id}/v${version}/${file.name}`;
    const mime = file.type || doc.mime_type;
    await this.storeFile(LIBRARY_BUCKET, path, file, mime);
    // Keep the old file: the history row points at it.
    await run(
      this.sb.from("library_document_history").insert({
        document_id: id,
        version: doc.version,
        file_name: doc.file_name,
        storage_path: doc.storage_path,
        updated_at: doc.updated_at,
        updated_by: doc.updated_by,
      }),
    );
    await this.write(
      this.sb
        .from("library_documents")
        .update({ file_name: file.name, mime_type: mime, size: file.size, version, storage_path: path, updated_by: me.id, updated_at: new Date().toISOString() })
        .eq("id", id)
        .select("id"),
      "the library",
    );
    return toDocument(await this.getDocument(id));
  }

  async updateDocument(id: string, patch: Parameters<DataAdapter["updateDocument"]>[1]) {
    const row: Record<string, unknown> = {};
    if (patch.title !== undefined) row.title = patch.title;
    if (patch.category !== undefined) row.category = patch.category;
    if (patch.description !== undefined) row.description = patch.description;
    if (patch.sortOrder !== undefined) row.sort_order = patch.sortOrder;
    await this.write(this.sb.from("library_documents").update(row).eq("id", id).select("id"), "the library");
    return toDocument(await this.getDocument(id));
  }

  async deleteDocument(id: string) {
    const doc = await this.getDocument(id);
    await this.write(this.sb.from("library_documents").delete().eq("id", id).select("id"), "the library");
    const history = (doc.library_document_history ?? []) as { storage_path?: string | null }[];
    const paths = [doc.storage_path, ...history.map((h) => h.storage_path)].filter((x): x is string => Boolean(x));
    if (paths.length) await this.sb.storage.from(LIBRARY_BUCKET).remove(paths);
  }

  async documentBlob(doc: LibraryDocument): Promise<Blob> {
    if (doc.source.kind === "url") {
      const res = await fetch(doc.source.url);
      if (!res.ok) throw new Error("Couldn’t download the file");
      return res.blob();
    }
    const { data, error } = await this.sb.storage.from(LIBRARY_BUCKET).download(doc.source.key);
    if (error || !data) throw new Error("Couldn’t download the file");
    return data;
  }

  /* ---------- records (RLS decides what comes back) ---------- */

  async listSubmissions(q: RecordQuery = {}): Promise<Submission[]> {
    let query = this.sb.from("submissions").select("*");
    if (q.projectIds?.length) query = query.in("project_id", q.projectIds);
    if (q.divisionIds?.length) query = query.in("division_id", q.divisionIds);
    if (q.templateIds?.length) query = query.in("template_id", q.templateIds);
    if (q.employeeIds?.length) query = query.in("submitted_by", q.employeeIds);
    if (q.from) query = query.gte("form_date", q.from);
    if (q.to) query = query.lte("form_date", q.to);
    if (q.status?.length) query = query.in("status", q.status);
    if (q.revised === "revised") query = query.gt("version", 1);
    if (q.revised === "original") query = query.eq("version", 1);
    const text = q.text?.trim().toLowerCase().replace(/[%_,()]/g, "");
    if (text) query = query.ilike("search_text", `%${text}%`);
    const rows = await run(query.order("submitted_at", { ascending: false }).limit(5000));
    return (rows as SubmissionRow[]).map(toSubmission);
  }

  async getSubmission(id: string) {
    const row = await run(this.sb.from("submissions").select("*").eq("id", id).maybeSingle<SubmissionRow>());
    return row ? toSubmission(row) : null;
  }

  async listVersions(submissionId: string) {
    const rows = await run(this.sb.from("submission_versions").select("*").eq("submission_id", submissionId).order("version").order("edited_at"));
    return (rows as VersionRow[]).map(toVersion);
  }

  async mediaBlob(attachmentId: string) {
    const row = await run(this.sb.from("submission_media").select("object_path").eq("id", attachmentId).maybeSingle<{ object_path: string }>());
    if (!row) return null;
    const { data } = await this.sb.storage.from(MEDIA_BUCKET).download(row.object_path);
    return data ?? null;
  }

  /* ---------- corrective actions and project activity (RLS and the function's own check decide what comes back) ---------- */

  async listActions(q: ActionQuery = {}): Promise<CorrectiveAction[]> {
    let query = this.sb.from("corrective_actions").select("*");
    if (q.status) query = query.eq("status", q.status);
    if (q.ownerIds?.length) query = query.in("owner_id", q.ownerIds);
    if (q.projectIds?.length) query = query.in("project_id", q.projectIds);
    if (q.submissionIds?.length) query = query.in("submission_id", q.submissionIds);
    const rows = await run(query.order("status", { ascending: false }).order("due", { ascending: true, nullsFirst: false }).limit(2000));
    return (rows as ActionRow[]).map(toAction);
  }

  async projectActivity(since: string): Promise<ProjectActivity[]> {
    const rows = await run(this.sb.rpc("project_activity", { since }));
    return ((rows ?? []) as ActivityRow[]).map(toActivity);
  }

  /* ---------- sync ---------- */

  /** Upload each photo/file to <employee id>/<attachment id>. Upsert makes a retried upload harmless. */
  private async uploadMedia(me: Employee, ids: string[], media: MediaSource) {
    for (const id of ids) {
      const blob = await media.get(id);
      if (!blob) continue; // uploaded and cleared from the device on an earlier attempt
      const path = `${me.id}/${id}`;
      const type = blob.type || "application/octet-stream";
      await this.storeFile(MEDIA_BUCKET, path, blob, type);
      await run(
        this.sb
          .from("submission_media")
          .upsert({ id, object_path: path, name: id, mime_type: type, size: blob.size, uploaded_by: me.id }, { onConflict: "id", ignoreDuplicates: true }),
      );
    }
  }

  private async rpc(fn: "submit_form" | "revise_submission" | "add_signatures" | "close_corrective_action", payload: unknown) {
    return (await run(this.sb.rpc(fn, { payload }))) as { id: string; duplicate: boolean };
  }

  async push(item: OutboxItem, media: MediaSource): Promise<PushResult> {
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new NetworkError("Offline");
    const me = await this.requireMe();

    if (item.kind === "submission") {
      const p = item.payload as SubmissionPayload;
      await this.uploadMedia(me, p.mediaIds, media);
      const r = await this.rpc("submit_form", { idempotencyKey: item.idempotencyKey, submission: p.submission });
      return { serverId: r.id, duplicate: r.duplicate };
    }

    if (item.kind === "revision") {
      const p = item.payload as RevisionPayload;
      await this.uploadMedia(me, p.mediaIds, media);
      // A readable diff for the history view. The server works out which signatures the change voids.
      const current = await this.getSubmission(p.submissionId);
      const template = current ? findTemplate(current.templateId) : undefined;
      let changes: unknown[] = [];
      if (current && template) {
        const dir = await kv.get<Directory>("directory");
        const names = new Map(dir?.employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]) ?? []);
        const topics = new Map(dir?.topics.map((t) => [t.id, t.title]) ?? []);
        changes = diffValues(template, current.values, p.values, { employeeName: (id) => names.get(id) ?? id, topicTitle: (id) => topics.get(id) ?? id });
      }
      const r = await this.rpc("revise_submission", {
        idempotencyKey: item.idempotencyKey,
        submissionId: p.submissionId,
        baseVersion: p.baseVersion,
        values: p.values,
        signatures: p.signatures,
        attachments: p.attachments,
        reason: p.reason,
        changes,
      });
      return { serverId: r.id, duplicate: r.duplicate };
    }

    if (item.kind === "action") {
      const p = item.payload as ActionClosePayload;
      await this.uploadMedia(me, p.mediaIds, media);
      const r = await this.rpc("close_corrective_action", { idempotencyKey: item.idempotencyKey, actionId: p.actionId, note: p.note, photos: p.photos });
      return { serverId: r.id, duplicate: r.duplicate };
    }

    const p = item.payload as SignaturePayload;
    const r = await this.rpc("add_signatures", { idempotencyKey: item.idempotencyKey, submissionId: p.submissionId, signatures: p.signatures });
    return { serverId: r.id, duplicate: r.duplicate };
  }
}
