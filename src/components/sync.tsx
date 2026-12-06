"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/lib/app/store";
import { drafts } from "@/lib/device/db";
import { describeItem, type OutboxItem } from "@/lib/sync/engine";
import { Icon } from "./icons";
import { Button, Empty, Sheet, Spinner, cx, deviceWord, relTime } from "./ui";

export type SyncState = "saved" | "syncing" | "synced" | "failed" | "draft";

export function itemState(item: Pick<OutboxItem, "status">): SyncState {
  return item.status === "pending" ? "saved" : item.status;
}

const STATE: Record<SyncState, { label: string; icon: string; cls: string }> = {
  draft: { label: "Draft", icon: "device", cls: "bg-ink/[0.06] text-ink-2" },
  saved: { label: "Waiting to send", icon: "device", cls: "bg-warn-wash text-warn" },
  syncing: { label: "Sending", icon: "cloud-up", cls: "bg-sky-wash text-sky" },
  synced: { label: "Synced", icon: "cloud-check", cls: "bg-ok-wash text-ok" },
  failed: { label: "Not sent", icon: "alert", cls: "bg-bad-wash text-bad" },
};

/** Per-form sync badge. */
export function SyncBadge({ state, label, className }: { state: SyncState; label?: string; className?: string }) {
  const s = STATE[state];
  return (
    <span data-sync-state={state} className={cx("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold whitespace-nowrap", s.cls, className)}>
      {state === "syncing" ? <Spinner size={13} /> : <Icon name={s.icon} size={14} strokeWidth={2} />}
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={label ?? s.label} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>
          {label ?? s.label}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Global indicator in the top bar / sidebar. Tapping opens the outbox. */
export function SyncIndicator({ compact }: { compact?: boolean }) {
  const { sync } = useApp();
  const [open, setOpen] = useState(false);
  const waiting = sync.pending + sync.syncing;

  let tone = "text-ink-3";
  let icon = "cloud-check";
  let text = "All synced";
  if (!sync.online) {
    tone = waiting ? "text-warn bg-warn-wash" : "text-ink-2 bg-ink/[0.06]";
    icon = "cloud-off";
    text = waiting ? `Offline · ${waiting} waiting` : "Offline";
  } else if (sync.syncing || (sync.flushing && waiting)) {
    tone = "text-sky bg-sky-wash";
    icon = "cloud-up";
    text = `Syncing ${waiting}`;
  } else if (sync.failed) {
    tone = "text-bad bg-bad-wash";
    icon = "alert";
    text = `${sync.failed} not synced`;
  } else if (sync.pending) {
    tone = "text-warn bg-warn-wash";
    icon = "device";
    text = `${sync.pending} waiting`;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="sync-indicator"
        data-online={sync.online}
        data-pending={waiting}
        aria-label={`Sync status: ${text}. Open outbox.`}
        className={cx("press inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-[13.5px] font-semibold whitespace-nowrap", tone, tone === "text-ink-3" && "hover:bg-ink/[0.05]")}
      >
        {sync.syncing ? <Spinner size={16} /> : <Icon name={icon} size={18} strokeWidth={1.9} />}
        <span className={cx(compact && "sr-only sm:not-sr-only")}>{text}</span>
      </button>
      <OutboxSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function OutboxSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { sync, engine, toast } = useApp();
  const router = useRouter();
  const items = sync.items;

  /** A refused form goes back to the person's drafts to fix; a refused signature or close goes back to its record. */
  async function reopen(i: OutboxItem) {
    if (!engine) return;
    if (i.kind === "submission" || i.kind === "revision") {
      const d = await drafts.get(i.refId);
      if (d) await drafts.put({ ...d, state: "editing", updatedAt: new Date().toISOString() });
      await engine.remove(i.id);
      onClose();
      router.push(d ? `/forms/fill/?d=${d.id}` : "/forms/");
      return;
    }
    await engine.remove(i.id);
    onClose();
    router.push(i.kind === "action" ? "/actions/" : `/forms/view/?id=${i.refId}`);
  }

  async function remove(i: OutboxItem) {
    if (!engine) return;
    // A refused form isn't thrown away: it goes back to the drafts, so nothing typed is lost.
    if (i.kind === "submission" || i.kind === "revision") {
      const d = await drafts.get(i.refId);
      if (d) await drafts.put({ ...d, state: "editing", updatedAt: new Date().toISOString() });
    }
    await engine.remove(i.id);
    toast(i.kind === "submission" || i.kind === "revision" ? "Taken out of the outbox. The form is back in your drafts." : "Taken out of the outbox", "ok");
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Sync"
      footer={
        sync.online ? (
          <Button variant="primary" block size="lg" icon="refresh" onClick={() => engine?.flush("manual")} disabled={!sync.pending && !sync.failed}>
            Sync now
          </Button>
        ) : (
          <p className="flex min-h-[52px] items-center justify-center gap-2 text-[15px] font-medium text-ink-3" role="status" data-testid="sync-waiting">
            <Icon name="cloud-off" size={19} /> Waiting for signal. Everything sends by itself.
          </p>
        )
      }
    >
      <div className="mb-4 flex items-center gap-3 rounded-[14px] bg-surface px-4 py-3.5 shadow-[0_0_0_1px_var(--color-hair)]">
        <Icon name={sync.online ? "wifi" : "cloud-off"} size={22} className={cx("shrink-0", sync.online ? "text-ok" : "text-warn")} />
        <div className="text-[15px] leading-snug">
          <div className="font-semibold">{sync.online ? "Connected" : "No signal"}</div>
          <div className="text-ink-3">
            {sync.online
              ? sync.lastSyncedAt
                ? `Last sync ${relTime(sync.lastSyncedAt)}`
                : "Nothing to send"
              : `Forms are saved on this ${deviceWord()} and send themselves when you’re back in range.`}
          </div>
        </div>
      </div>
      {items.length === 0 ? (
        <Empty icon="cloud-check" title="Outbox is empty">
          Forms you submit show here until the office has them.
        </Empty>
      ) : (
        <ul className="divide-y divide-hair border-y border-hair">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3.5" data-testid="outbox-row">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15.5px] font-semibold">{i.label}</div>
                <div className="tnum truncate text-[13.5px] text-ink-3">
                  {i.kind === "revision" ? "Revision · " : i.kind === "signature" ? "Signatures · " : i.kind === "action" ? "Corrective action · " : ""}
                  {i.status === "synced" && i.syncedAt ? `Sent ${relTime(i.syncedAt)}` : `Saved ${relTime(i.createdAt)}`}
                  {i.attempts > 0 && i.status !== "synced" ? ` · ${i.attempts} ${i.attempts === 1 ? "try" : "tries"}` : ""}
                </div>
              </div>
              {i.status === "failed" && i.rejected ? (
                <>
                  <SyncBadge state="failed" label="Not accepted" />
                  <div className="w-full">
                    <p className="text-[14px] leading-snug text-bad" data-testid="outbox-error">{i.lastError ?? "The office didn’t accept this."}</p>
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" icon="edit" onClick={() => reopen(i)} data-testid="outbox-open">
                        {i.kind === "submission" || i.kind === "revision" ? "Open and fix" : "Open"}
                      </Button>
                      <Button size="sm" variant="quiet" onClick={() => remove(i)} data-testid="outbox-remove">
                        Take out of outbox
                      </Button>
                    </div>
                  </div>
                </>
              ) : i.status === "failed" ? (
                <button onClick={() => engine?.retry(i.id)} className="press rounded-full" aria-label="Retry">
                  <SyncBadge state="failed" label={i.rejected ? "Not accepted · retry" : "Failed · retry"} />
                </button>
              ) : (
                <SyncBadge state={itemState(i)} label={i.status === "pending" ? describeItem(i) : undefined} />
              )}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
