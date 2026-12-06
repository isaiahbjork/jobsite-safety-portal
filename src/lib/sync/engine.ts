// Offline outbox and sync engine.
//
// Every submission is written to an on-device outbox first, with a client-generated idempotency key.
// The engine pushes items in order when there is a connection, retries with exponential backoff and
// jitter, and the server stores each idempotency key once, so a retry after a lost response can never
// create a duplicate record.

export type OutboxStatus = "pending" | "syncing" | "synced" | "failed";
export type OutboxKind = "submission" | "revision" | "signature" | "action";

export interface OutboxItem<P = unknown> {
  id: string;
  idempotencyKey: string;
  kind: OutboxKind;
  /** The draft or submission this item belongs to. */
  refId: string;
  label: string;
  projectId: string;
  createdAt: number;
  status: OutboxStatus;
  attempts: number;
  nextAttemptAt: number;
  lastAttemptAt: number | null;
  lastError: string | null;
  /** True when the server refused the item; it is not retried automatically. */
  rejected: boolean;
  syncedAt: number | null;
  serverId: string | null;
  duplicate: boolean;
  /** Employee who queued it. Only that person's session sends it, so a shared phone never submits as someone else. */
  ownerId?: string;
  payload: P;
}

export interface OutboxStore {
  list(): Promise<OutboxItem[]>;
  get(id: string): Promise<OutboxItem | undefined>;
  put(item: OutboxItem): Promise<void>;
  delete(id: string): Promise<void>;
}

/** The connection dropped or the server could not be reached. Safe to retry. */
export class NetworkError extends Error {
  constructor(message = "No connection") {
    super(message);
    this.name = "NetworkError";
  }
}

/** The server understood the request and refused it (validation, permissions, conflict). */
export class RejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RejectedError";
  }
}

export interface PushResult {
  serverId: string;
  /** The server already had this idempotency key and returned the existing record. */
  duplicate: boolean;
}

export interface Transport {
  push(item: OutboxItem): Promise<PushResult>;
}

export interface SyncEnv {
  now(): number;
  online(): boolean;
  random(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  /** Cross-tab mutual exclusion (navigator.locks in the browser). */
  withLock?<T>(fn: () => Promise<T>): Promise<T>;
}

export const BACKOFF = { baseMs: 2_000, maxMs: 5 * 60_000, maxAttempts: 8, jitter: 0.25 };

/** Delay before attempt n+1 after n failures: base·2^(n-1), capped, ±jitter. */
export function backoffDelay(failures: number, random: () => number = Math.random, cfg = BACKOFF) {
  const exp = Math.min(cfg.maxMs, cfg.baseMs * 2 ** Math.max(0, failures - 1));
  const spread = exp * cfg.jitter;
  return Math.round(Math.min(cfg.maxMs, exp - spread + random() * spread * 2));
}

export type FlushReason = "enqueue" | "online" | "visible" | "timer" | "manual" | "start" | "background";

export interface SyncSnapshot {
  items: OutboxItem[];
  pending: number;
  syncing: number;
  failed: number;
  online: boolean;
  flushing: boolean;
  lastSyncedAt: number | null;
  nextRetryAt: number | null;
}

export interface EnqueueInput<P> {
  kind: OutboxKind;
  refId: string;
  label: string;
  projectId: string;
  payload: P;
  idempotencyKey?: string;
  id?: string;
  ownerId?: string;
}

export function uuid(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

type Listener = (s: SyncSnapshot) => void;
type ItemListener = (item: OutboxItem) => void;

export class SyncEngine {
  private inflight: Promise<FlushOutcome> | null = null;
  private queued: FlushReason | null = null;
  private timer: unknown = null;
  private listeners = new Set<Listener>();
  private syncedListeners = new Set<ItemListener>();
  private cache: OutboxItem[] = [];
  private flushing = false;
  /** undefined: no owner filtering (tests, single-user). null: signed out, send nothing owned. */
  private owner: string | null | undefined = undefined;

  constructor(
    private store: OutboxStore,
    private transport: Transport,
    private env: SyncEnv,
    private cfg = BACKOFF,
  ) {}

  /* ---------- observation ---------- */

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  onSynced(fn: ItemListener) {
    this.syncedListeners.add(fn);
    return () => this.syncedListeners.delete(fn);
  }

  /** Scope the outbox to the signed-in employee (null when signed out). */
  setOwner(id: string | null) {
    this.owner = id;
    this.emit();
    if (id) void this.flush("start");
  }

  private mine(i: OutboxItem) {
    return this.owner === undefined || !i.ownerId || i.ownerId === this.owner;
  }

  snapshot(): SyncSnapshot {
    const items = this.cache.filter((i) => this.mine(i)).sort((a, b) => b.createdAt - a.createdAt);
    const waiting = items.filter((i) => i.status === "pending" || i.status === "failed");
    return {
      items,
      pending: items.filter((i) => i.status === "pending").length,
      syncing: items.filter((i) => i.status === "syncing").length,
      failed: items.filter((i) => i.status === "failed").length,
      online: this.env.online(),
      flushing: this.flushing,
      lastSyncedAt: items.reduce<number | null>((m, i) => (i.syncedAt && (!m || i.syncedAt > m) ? i.syncedAt : m), null),
      nextRetryAt: waiting.length ? Math.min(...waiting.filter((i) => !i.rejected).map((i) => i.nextAttemptAt)) || null : null,
    };
  }

  async refresh() {
    this.cache = await this.store.list();
    this.emit();
  }

  private emit() {
    const s = this.snapshot();
    for (const l of this.listeners) l(s);
  }

  private async save(item: OutboxItem) {
    await this.store.put(item);
    const i = this.cache.findIndex((x) => x.id === item.id);
    if (i >= 0) this.cache[i] = item;
    else this.cache.push(item);
    this.emit();
  }

  /* ---------- writes ---------- */

  async enqueue<P>(input: EnqueueInput<P>): Promise<OutboxItem<P>> {
    const now = this.env.now();
    const item: OutboxItem<P> = {
      id: input.id ?? uuid(),
      idempotencyKey: input.idempotencyKey ?? uuid(),
      kind: input.kind,
      refId: input.refId,
      label: input.label,
      projectId: input.projectId,
      createdAt: now,
      status: "pending",
      attempts: 0,
      nextAttemptAt: now,
      lastAttemptAt: null,
      lastError: null,
      rejected: false,
      syncedAt: null,
      serverId: null,
      duplicate: false,
      ownerId: input.ownerId,
      payload: input.payload,
    };
    await this.save(item as OutboxItem);
    void this.flush("enqueue");
    return item;
  }

  async retry(id: string) {
    const item = await this.store.get(id);
    if (!item || item.status === "synced") return;
    await this.save({ ...item, status: "pending", rejected: false, nextAttemptAt: this.env.now(), lastError: null });
    return this.flush("manual");
  }

  /** Take an item out of the outbox (one the server refused, once the person has dealt with it). */
  async remove(id: string) {
    await this.store.delete(id);
    await this.refresh();
  }

  /** Remove synced items older than maxAgeMs, keeping the history short. */
  async prune(maxAgeMs = 7 * 24 * 3600_000) {
    const cutoff = this.env.now() - maxAgeMs;
    for (const item of await this.store.list()) if (item.status === "synced" && (item.syncedAt ?? 0) < cutoff) await this.store.delete(item.id);
    await this.refresh();
  }

  /* ---------- the flush loop ---------- */

  flush(reason: FlushReason = "manual"): Promise<FlushOutcome> {
    if (this.inflight) {
      // A flush is running. Queue one more pass so a trigger that arrives mid-flush (coming back online,
      // a new submission) is never swallowed. A pass that skips backoff wins over one that respects it.
      this.queued = this.queued && respectsBackoff(reason) ? this.queued : reason;
      return this.inflight;
    }
    this.inflight = (async () => {
      let total: FlushOutcome = { pushed: 0, duplicates: 0, failed: 0, remaining: 0, stoppedOffline: false };
      let next: FlushReason | null = reason;
      while (next) {
        this.queued = null;
        const r: FlushReason = next;
        const run = () => this.runOnce(r);
        const o = this.env.withLock ? await this.env.withLock(run) : await run();
        total = { ...o, pushed: total.pushed + o.pushed, duplicates: total.duplicates + o.duplicates, failed: total.failed + o.failed };
        next = this.queued;
      }
      return total;
    })().finally(() => {
      this.inflight = null;
      this.flushing = false;
      this.emit();
      this.schedule();
    });
    return this.inflight;
  }

  private async runOnce(reason: FlushReason): Promise<FlushOutcome> {
    const out: FlushOutcome = { pushed: 0, duplicates: 0, failed: 0, remaining: 0, stoppedOffline: false };
    this.cache = await this.store.list();
    if (!this.env.online()) {
      out.stoppedOffline = true;
      out.remaining = this.cache.filter((i) => i.status !== "synced").length;
      this.emit();
      return out;
    }
    // Triggers that mean "conditions changed" (online, app visible, tap) skip the backoff wait.
    const respectBackoff = respectsBackoff(reason);
    const queue = this.cache
      .filter((i) => this.mine(i))
      .filter((i) => i.status === "pending" || i.status === "syncing" || (i.status === "failed" && !i.rejected && !respectBackoff))
      .sort((a, b) => a.createdAt - b.createdAt);

    this.flushing = queue.length > 0;
    for (const original of queue) {
      // Keep submission order: if the oldest item is still waiting out its backoff, everything behind it waits too.
      if (respectBackoff && original.nextAttemptAt > this.env.now()) break;
      let item: OutboxItem = { ...original, status: "syncing", lastAttemptAt: this.env.now() };
      await this.save(item);
      try {
        const res = await this.transport.push(item);
        item = { ...item, status: "synced", syncedAt: this.env.now(), serverId: res.serverId, duplicate: res.duplicate, lastError: null };
        await this.save(item);
        if (res.duplicate) out.duplicates++;
        else out.pushed++;
        for (const l of this.syncedListeners) l(item);
      } catch (err) {
        const attempts = item.attempts + 1;
        if (err instanceof RejectedError) {
          item = { ...item, attempts, status: "failed", rejected: true, lastError: err.message };
          await this.save(item);
          out.failed++;
          continue;
        }
        const exhausted = attempts >= this.cfg.maxAttempts;
        item = {
          ...item,
          attempts,
          status: exhausted ? "failed" : "pending",
          nextAttemptAt: this.env.now() + backoffDelay(attempts, this.env.random, this.cfg),
          lastError: err instanceof Error ? err.message : "No connection",
        };
        await this.save(item);
        out.failed++;
        // The network is down for everything else too. Stop and wait for the retry timer or a trigger.
        out.stoppedOffline = true;
        break;
      }
    }
    out.remaining = this.cache.filter((i) => i.status !== "synced").length;
    return out;
  }

  private schedule() {
    if (this.timer) this.env.clearTimer(this.timer);
    this.timer = null;
    // Only pending items run on the timer. Failed ones wait for a trigger (online, app visible, tap to retry).
    const waiting = this.cache.filter((i) => i.status === "pending");
    if (!waiting.length) return;
    const next = Math.min(...waiting.map((i) => i.nextAttemptAt));
    const delay = Math.max(250, next - this.env.now());
    this.timer = this.env.setTimer(() => {
      this.timer = null;
      void this.flush("timer");
    }, delay);
  }

  /** Wire the browser triggers: coming back online, returning to the app, and the service worker. */
  attach(win: Window & typeof globalThis): () => void {
    const onOnline = () => void this.flush("online");
    const onOffline = () => this.emit();
    const onVisible = () => {
      if (win.document.visibilityState === "visible") void this.flush("visible");
    };
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "outbox:flush") void this.flush("background");
    };
    win.addEventListener("online", onOnline);
    win.addEventListener("offline", onOffline);
    win.document.addEventListener("visibilitychange", onVisible);
    win.navigator.serviceWorker?.addEventListener("message", onMessage);
    void this.refresh().then(() => this.flush("start"));
    return () => {
      win.removeEventListener("online", onOnline);
      win.removeEventListener("offline", onOffline);
      win.document.removeEventListener("visibilitychange", onVisible);
      win.navigator.serviceWorker?.removeEventListener("message", onMessage);
      if (this.timer) this.env.clearTimer(this.timer);
    };
  }
}

function respectsBackoff(reason: FlushReason) {
  return reason === "timer" || reason === "enqueue";
}

export interface FlushOutcome {
  pushed: number;
  duplicates: number;
  failed: number;
  remaining: number;
  stoppedOffline: boolean;
}

export function browserEnv(): SyncEnv {
  return {
    now: () => Date.now(),
    online: () => (typeof navigator === "undefined" ? true : navigator.onLine),
    random: Math.random,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    withLock:
      typeof navigator !== "undefined" && "locks" in navigator
        ? (fn) => navigator.locks.request("outbox-flush", fn) as ReturnType<typeof fn>
        : undefined,
  };
}

/** Wording for each state, shared by the per-form badge and the global indicator. */
export function describeItem(item: Pick<OutboxItem, "status" | "attempts" | "rejected" | "lastError">) {
  switch (item.status) {
    case "pending":
      return item.attempts > 0 ? "Waiting to send · retrying" : "Waiting to send";
    case "syncing":
      return "Sending";
    case "synced":
      return "Synced";
    case "failed":
      return item.rejected ? `Not accepted: ${item.lastError ?? "error"}` : "Not sent · will retry";
  }
}
