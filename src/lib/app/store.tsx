"use client";

// App-wide state: the signed-in employee, the directory (people, projects, topics), the chosen
// project, and the sync engine. Everything else is fetched by the screen that needs it.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { canFileOnProject, tilesFor, type RoleTileMatrix } from "../access";
import type { DataAdapter, Directory } from "../data/adapter";
import { getAdapter } from "../data";
import type { Employee, Project, Tile } from "../data/types";
import { blobs, drafts, idbOutboxStore, kv } from "../device/db";
import { SyncEngine, browserEnv, type OutboxItem, type SyncSnapshot } from "../sync/engine";

export interface Toast {
  id: number;
  text: string;
  tone?: "neutral" | "ok" | "bad";
}

interface AppState {
  adapter: DataAdapter | null;
  status: "booting" | "signed-out" | "ready";
  me: Employee | null;
  dir: Directory | null;
  tiles: Tile[];
  /** Projects this person can file forms on. */
  myProjects: Project[];
  project: Project | null;
  setProjectId: (id: string) => void;
  engine: SyncEngine | null;
  sync: SyncSnapshot;
  signedIn: (e: Employee) => Promise<void>;
  signOut: () => Promise<void>;
  /** Sign out, but first confirm when this person has drafts or unsent forms on the phone. */
  askSignOut: () => void;
  signOutAsked: boolean;
  cancelSignOut: () => void;
  reloadDirectory: () => Promise<void>;
  employeeName: (id: string) => string;
  topicTitle: (id: string) => string;
  toast: (text: string, tone?: Toast["tone"]) => void;
  toasts: Toast[];
  /** Bumped whenever an outbox item syncs, so lists can refetch. */
  syncTick: number;
}

const EMPTY_SYNC: SyncSnapshot = { items: [], pending: 0, syncing: 0, failed: 0, online: true, flushing: false, lastSyncedAt: null, nextRetryAt: null };

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [adapter, setAdapter] = useState<DataAdapter | null>(null);
  const [status, setStatus] = useState<AppState["status"]>("booting");
  const [me, setMe] = useState<Employee | null>(null);
  const [dir, setDir] = useState<Directory | null>(null);
  const [projectId, setProjectIdState] = useState<string | null>(null);
  const [sync, setSync] = useState<SyncSnapshot>(EMPTY_SYNC);
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [syncTick, setSyncTick] = useState(0);
  const [signOutAsked, setSignOutAsked] = useState(false);
  const toastId = useRef(0);

  const toast = useCallback((text: string, tone: Toast["tone"] = "neutral") => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);

  const loadDirectory = useCallback(async (a: DataAdapter) => {
    try {
      const d = await a.loadDirectory();
      setDir(d);
      void kv.set("directory", d); // offline copy for the Supabase backend
    } catch {
      const cached = await kv.get<Directory>("directory");
      if (cached) setDir(cached);
    }
  }, []);

  // Boot: pick the adapter, restore the session, start the sync engine.
  useEffect(() => {
    let detach: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const a = await getAdapter();
      if (cancelled) return;
      setAdapter(a);
      const eng = new SyncEngine(
        idbOutboxStore,
        { push: (item: OutboxItem) => a.push(item, { get: async (id) => (await blobs.get(id))?.blob ?? null }) },
        browserEnv(),
      );
      eng.subscribe(setSync);
      eng.onSynced(async (item) => {
        // The server has it: clear the draft and the device copies of its photos.
        if (item.kind === "submission") {
          const d = await drafts.get(item.refId);
          if (d) await drafts.delete(d.id);
          const ids = (item.payload as { mediaIds?: string[] }).mediaIds ?? [];
          for (const id of ids) await blobs.delete(id);
        }
        if (item.kind === "revision") await drafts.delete(item.refId);
        if (item.kind === "action") for (const id of (item.payload as { mediaIds?: string[] }).mediaIds ?? []) await blobs.delete(id);
        setSyncTick((t) => t + 1);
      });
      setEngine(eng);
      const user = await a.currentUser().catch(() => null);
      const savedProject = await kv.get<string>("projectId");
      if (savedProject) setProjectIdState(savedProject);
      eng.setOwner(user?.id ?? null);
      if (user) {
        setMe(user);
        await loadDirectory(a);
        setStatus("ready");
      } else setStatus("signed-out");
      detach = eng.attach(window);
      void eng.prune();
    })();
    return () => {
      cancelled = true;
      detach?.();
    };
  }, [loadDirectory]);

  const signedIn = useCallback(
    async (e: Employee) => {
      setMe(e);
      engine?.setOwner(e.id);
      if (adapter) await loadDirectory(adapter);
      setStatus("ready");
      void engine?.flush("manual");
    },
    [adapter, engine, loadDirectory],
  );

  const signOut = useCallback(async () => {
    await adapter?.signOut();
    engine?.setOwner(null);
    setSignOutAsked(false);
    setMe(null);
    setDir(null);
    setStatus("signed-out");
  }, [adapter, engine]);

  const reloadDirectory = useCallback(async () => {
    if (!adapter) return;
    const user = await adapter.currentUser();
    if (user) setMe(user);
    await loadDirectory(adapter);
  }, [adapter, loadDirectory]);

  const matrix: RoleTileMatrix | undefined = dir?.roleTiles;
  const tiles = useMemo(() => (me ? tilesFor(me, matrix) : []), [me, matrix]);

  const myProjects = useMemo(() => {
    if (!me || !dir) return [];
    const managed = dir.divisions.filter((d) => d.managerId === me.id).map((d) => d.id);
    return dir.projects.filter((p) => canFileOnProject(me, p, managed)).sort((a, b) => {
      // Assigned projects first, then by number.
      const ai = a.personnelIds.includes(me.id) || a.superintendentId === me.id || a.pmId === me.id ? 0 : 1;
      const bi = b.personnelIds.includes(me.id) || b.superintendentId === me.id || b.pmId === me.id ? 0 : 1;
      return ai - bi || b.number.localeCompare(a.number);
    });
  }, [me, dir]);

  const project = useMemo(() => myProjects.find((p) => p.id === projectId) ?? myProjects[0] ?? null, [myProjects, projectId]);

  const setProjectId = useCallback((id: string) => {
    setProjectIdState(id);
    void kv.set("projectId", id);
  }, []);

  const names = useMemo(() => new Map(dir?.employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]) ?? []), [dir]);
  const topics = useMemo(() => new Map(dir?.topics.map((t) => [t.id, t.title]) ?? []), [dir]);
  const employeeName = useCallback((id: string) => names.get(id) ?? "Unknown", [names]);
  const topicTitle = useCallback((id: string) => topics.get(id) ?? id, [topics]);

  const value: AppState = {
    adapter,
    status,
    me,
    dir,
    tiles,
    myProjects,
    project,
    setProjectId,
    engine,
    sync,
    signedIn,
    signOut,
    askSignOut: () => setSignOutAsked(true),
    signOutAsked,
    cancelSignOut: () => setSignOutAsked(false),
    reloadDirectory,
    employeeName,
    topicTitle,
    toast,
    toasts,
    syncTick,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
