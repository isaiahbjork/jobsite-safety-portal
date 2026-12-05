import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  BACKOFF,
  NetworkError,
  RejectedError,
  SyncEngine,
  backoffDelay,
  describeItem,
  type OutboxItem,
  type OutboxStore,
  type SyncEnv,
  type Transport,
} from "@/lib/sync/engine";
import { idbOutboxStore, resetDeviceDb } from "@/lib/device/db";

/* ---------- test doubles ---------- */

function memoryStore(): OutboxStore & { rows: Map<string, OutboxItem> } {
  const rows = new Map<string, OutboxItem>();
  return {
    rows,
    list: async () => [...rows.values()].map((r) => structuredClone(r)),
    get: async (id) => (rows.has(id) ? structuredClone(rows.get(id)!) : undefined),
    put: async (item) => void rows.set(item.id, structuredClone(item)),
    delete: async (id) => void rows.delete(id),
  };
}

/** A server that stores each idempotency key once, like the submit_form() function in Postgres. */
class FakeServer implements Transport {
  records = new Map<string, { id: string; payload: unknown }>();
  calls = 0;
  /** Scripted failures, consumed in order: "down" (no connection), "lost" (stored, response lost), "reject". */
  script: ("down" | "lost" | "reject")[] = [];

  async push(item: OutboxItem) {
    this.calls++;
    const step = this.script.shift();
    if (step === "down") throw new NetworkError("Failed to fetch");
    if (step === "reject") throw new RejectedError("Project is closed");
    const existing = this.records.get(item.idempotencyKey);
    const record = existing ?? { id: `srv-${this.records.size + 1}`, payload: item.payload };
    if (!existing) this.records.set(item.idempotencyKey, record);
    if (step === "lost") throw new NetworkError("Connection reset");
    return { serverId: record.id, duplicate: Boolean(existing) };
  }
}

function fakeEnv() {
  const env = {
    t: 1_000_000,
    isOnline: true,
    timers: [] as { at: number; fn: () => void; id: number }[],
    nextId: 1,
    now: () => env.t,
    online: () => env.isOnline,
    random: () => 0.5,
    setTimer: (fn: () => void, ms: number) => {
      const id = env.nextId++;
      env.timers.push({ at: env.t + ms, fn, id });
      return id;
    },
    clearTimer: (id: unknown) => {
      env.timers = env.timers.filter((x) => x.id !== id);
    },
    /** Advance the clock and fire due timers. */
    async advance(ms: number) {
      env.t += ms;
      const due = env.timers.filter((x) => x.at <= env.t);
      env.timers = env.timers.filter((x) => x.at > env.t);
      for (const d of due) d.fn();
      await settle();
    },
  };
  return env satisfies SyncEnv & Record<string, unknown>;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function setup() {
  const store = memoryStore();
  const server = new FakeServer();
  const env = fakeEnv();
  const engine = new SyncEngine(store, server, env);
  return { store, server, env, engine };
}

const enqueue = (engine: SyncEngine, label = "Daily Report") =>
  engine.enqueue({ kind: "submission", refId: "draft-1", label, projectId: "p1", payload: { values: { crew: 6 } } });

/* ---------- tests ---------- */

describe("backoff", () => {
  it("doubles from 2 s and caps at 5 minutes, with bounded jitter", () => {
    const mid = () => 0.5;
    expect([1, 2, 3, 4, 5].map((n) => backoffDelay(n, mid))).toEqual([2000, 4000, 8000, 16000, 32000]);
    expect(backoffDelay(20, mid)).toBe(BACKOFF.maxMs);
    expect(backoffDelay(3, () => 0)).toBe(6000);
    expect(backoffDelay(3, () => 1)).toBe(10000);
  });
});

describe("sync engine", () => {
  it("keeps a submission on the device while offline and syncs it when the connection returns", async () => {
    const { engine, env, server, store } = await setup();
    env.isOnline = false;
    const item = await enqueue(engine);
    await settle();
    expect(server.calls).toBe(0);
    expect(store.rows.get(item.id)?.status).toBe("pending");
    expect(describeItem(store.rows.get(item.id)!)).toBe("Waiting to send");

    env.isOnline = true;
    await engine.flush("online");
    expect(store.rows.get(item.id)).toMatchObject({ status: "synced", serverId: "srv-1", duplicate: false });
    expect(server.records.size).toBe(1);
  });

  it("retries with backoff after a network failure", async () => {
    const { engine, env, server, store } = await setup();
    server.script = ["down", "down"];
    const item = await enqueue(engine);
    await settle();
    expect(store.rows.get(item.id)).toMatchObject({ status: "pending", attempts: 1, nextAttemptAt: env.t + 2000 });
    expect(describeItem(store.rows.get(item.id)!)).toBe("Waiting to send · retrying");

    await env.advance(1000); // too early
    expect(server.calls).toBe(1);
    await env.advance(1000); // first retry fails again, next wait is 4 s
    expect(server.calls).toBe(2);
    expect(store.rows.get(item.id)).toMatchObject({ attempts: 2, nextAttemptAt: env.t + 4000 });
    await env.advance(4000);
    expect(server.calls).toBe(3);
    expect(store.rows.get(item.id)?.status).toBe("synced");
  });

  it("never creates a duplicate when the response is lost after the server stored the record", async () => {
    const { engine, env, server, store } = await setup();
    server.script = ["lost"];
    const item = await enqueue(engine);
    await settle();
    expect(server.records.size).toBe(1);
    expect(store.rows.get(item.id)?.status).toBe("pending");

    await env.advance(2000);
    expect(server.calls).toBe(2);
    expect(server.records.size).toBe(1);
    expect(store.rows.get(item.id)).toMatchObject({ status: "synced", duplicate: true, serverId: "srv-1" });
  });

  it("runs one flush at a time however many triggers fire", async () => {
    const { engine, server } = await setup();
    await engine.enqueue({ kind: "submission", refId: "a", label: "A", projectId: "p", payload: {} });
    await Promise.all([engine.flush("online"), engine.flush("visible"), engine.flush("manual"), engine.flush("background")]);
    expect(server.calls).toBe(1);
    expect(server.records.size).toBe(1);
  });

  it("pushes in the order forms were submitted and stops at the first network error", async () => {
    const { engine, env, server, store } = await setup();
    env.isOnline = false;
    const a = await engine.enqueue({ kind: "submission", refId: "a", label: "A", projectId: "p", payload: { n: 1 } });
    env.t += 10;
    const b = await engine.enqueue({ kind: "revision", refId: "a", label: "A rev", projectId: "p", payload: { n: 2 } });
    env.isOnline = true;
    server.script = ["down"];
    await engine.flush("online");
    expect(server.calls).toBe(1);
    expect(store.rows.get(b.id)?.attempts).toBe(0);
    await engine.flush("manual");
    expect([...server.records.values()].map((r) => r.payload)).toEqual([{ n: 1 }, { n: 2 }]);
    expect(store.rows.get(a.id)?.status).toBe("synced");
  });

  it("marks refused items failed and does not retry them on its own", async () => {
    const { engine, env, server, store } = await setup();
    server.script = ["reject"];
    const item = await enqueue(engine);
    await settle();
    expect(store.rows.get(item.id)).toMatchObject({ status: "failed", rejected: true, lastError: "Project is closed" });
    expect(describeItem(store.rows.get(item.id)!)).toBe("Not accepted: Project is closed");
    await env.advance(60_000);
    expect(server.calls).toBe(1);
    await engine.retry(item.id);
    expect(store.rows.get(item.id)?.status).toBe("synced");
  });

  it("gives up after the attempt limit until the connection or the app comes back", async () => {
    const { engine, server, store } = await setup();
    server.script = Array(BACKOFF.maxAttempts).fill("down");
    const item = await enqueue(engine);
    await settle();
    for (let i = 1; i < BACKOFF.maxAttempts; i++) await engine.flush("manual");
    await settle();
    expect(store.rows.get(item.id)).toMatchObject({ status: "failed", rejected: false, attempts: BACKOFF.maxAttempts });
    await engine.flush("online");
    expect(store.rows.get(item.id)?.status).toBe("synced");
  });

  it("reports a snapshot for the global indicator", async () => {
    const { engine, env } = await setup();
    const seen: number[] = [];
    engine.subscribe((s) => seen.push(s.pending));
    env.isOnline = false;
    await enqueue(engine);
    await enqueue(engine);
    await settle();
    expect(engine.snapshot()).toMatchObject({ pending: 2, syncing: 0, failed: 0, online: false });
    env.isOnline = true;
    await engine.flush("online");
    expect(engine.snapshot()).toMatchObject({ pending: 0, syncing: 0 });
    expect(seen).toContain(2);
  });
});

describe("IndexedDB outbox", () => {
  beforeEach(async () => {
    resetDeviceDb();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("halvard-device");
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  });

  it("survives an app restart mid-sync without duplicating", async () => {
    const server = new FakeServer();
    const env = fakeEnv();
    env.isOnline = false;
    const first = new SyncEngine(idbOutboxStore, server, env);
    const item = await enqueue(first);
    // Simulate the app being killed while the item was marked "syncing" and the server had stored it.
    await idbOutboxStore.put({ ...item, status: "syncing" } as OutboxItem);
    await server.push({ ...item } as OutboxItem);
    server.calls = 0;

    env.isOnline = true;
    const second = new SyncEngine(idbOutboxStore, server, env);
    await second.flush("start");
    const stored = await idbOutboxStore.get(item.id);
    expect(stored).toMatchObject({ status: "synced", duplicate: true });
    expect(server.records.size).toBe(1);
  });
});

describe("shared phones", () => {
  it("only sends and shows the signed-in person's outbox items", async () => {
    const store = memoryStore();
    const server = new FakeServer();
    const env = fakeEnv();
    const engine = new SyncEngine(store, server, env);
    env.isOnline = false;
    engine.setOwner("luis");
    await engine.enqueue({ kind: "submission", refId: "d1", label: "Near Miss", projectId: "p1", payload: {}, ownerId: "luis" });
    engine.setOwner("marcus");
    expect(engine.snapshot().items).toHaveLength(0);
    env.isOnline = true;
    await engine.flush("manual");
    expect(server.calls).toBe(0); // Marcus's session never submits Luis's form
    engine.setOwner("luis");
    await engine.flush("manual");
    expect(server.records.size).toBe(1);
    expect(engine.snapshot().items[0].status).toBe("synced");
  });
});
