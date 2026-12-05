// On-device storage: drafts, the outbox, captured photos/files and small settings.
// This database is per device and is never the system of record. The server (LocalAdapter's
// emulated backend or Supabase) is.

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Draft } from "../data/types";
import type { OutboxItem, OutboxStore } from "../sync/engine";
import { packBlob, unpackBlob, type PackedBlob } from "../idb-blob";

export interface StoredBlob {
  id: string;
  blob: Blob;
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  createdAt: string;
}

interface DeviceSchema extends DBSchema {
  drafts: { key: string; value: Draft; indexes: { byUpdated: string } };
  outbox: { key: string; value: OutboxItem; indexes: { byRef: string } };
  blobs: { key: string; value: Omit<StoredBlob, "blob"> & { blob: Blob | PackedBlob } };
  kv: { key: string; value: unknown };
}

export const DEVICE_DB = "halvard-device";
let dbPromise: Promise<IDBPDatabase<DeviceSchema>> | null = null;

export function deviceDb() {
  dbPromise ??= openDB<DeviceSchema>(DEVICE_DB, 1, {
    upgrade(db) {
      const drafts = db.createObjectStore("drafts", { keyPath: "id" });
      drafts.createIndex("byUpdated", "updatedAt");
      const outbox = db.createObjectStore("outbox", { keyPath: "id" });
      outbox.createIndex("byRef", "refId");
      db.createObjectStore("blobs", { keyPath: "id" });
      db.createObjectStore("kv");
    },
  });
  return dbPromise;
}

/** For tests: forget the open connection. */
export function resetDeviceDb() {
  dbPromise = null;
}

export const draftOwner = (d: Draft) => d.ownerId ?? d.context.employee.id;

export const drafts = {
  /** Drafts on this device. Pass the signed-in employee to see only theirs. */
  async list(ownerId?: string) {
    const db = await deviceDb();
    return (await db.getAll("drafts")).filter((d) => !ownerId || draftOwner(d) === ownerId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async get(id: string) {
    return (await deviceDb()).get("drafts", id);
  },
  async put(d: Draft) {
    await (await deviceDb()).put("drafts", d);
  },
  async delete(id: string) {
    await (await deviceDb()).delete("drafts", id);
  },
};

export const blobs = {
  async put(b: StoredBlob) {
    const packed = await packBlob(b.blob); // before the transaction opens
    await (await deviceDb()).put("blobs", { ...b, blob: packed });
  },
  async get(id: string): Promise<StoredBlob | undefined> {
    const r = await (await deviceDb()).get("blobs", id);
    const blob = unpackBlob(r?.blob);
    return r && blob ? { ...r, blob } : undefined;
  },
  async delete(id: string) {
    await (await deviceDb()).delete("blobs", id);
  },
};

export const kv = {
  async get<T>(key: string): Promise<T | undefined> {
    return (await (await deviceDb()).get("kv", key)) as T | undefined;
  },
  async set(key: string, value: unknown) {
    await (await deviceDb()).put("kv", value, key);
  },
  async delete(key: string) {
    await (await deviceDb()).delete("kv", key);
  },
};

export const idbOutboxStore: OutboxStore = {
  async list() {
    return (await deviceDb()).getAll("outbox");
  },
  async get(id) {
    return (await deviceDb()).get("outbox", id);
  },
  async put(item) {
    await (await deviceDb()).put("outbox", item);
  },
  async delete(id) {
    await (await deviceDb()).delete("outbox", id);
  },
};
