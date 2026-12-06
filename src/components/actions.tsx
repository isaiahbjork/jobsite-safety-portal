"use client";

// Corrective actions as their own records: a row for lists, and the sheet where one is worked and closed.
// Closing is a status change on the action (note + after photos), never an edit to the inspection.

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { canAccessProject, canReviseRecords } from "@/lib/access";
import { useApp } from "@/lib/app/store";
import type { ActionClosePayload } from "@/lib/data/adapter";
import type { Attachment, CorrectiveAction } from "@/lib/data/types";
import { blobs } from "@/lib/device/db";
import { actionOverdue, actionTitle } from "@/lib/forms/engine";
import { findTemplate } from "@/lib/forms/templates";
import { addAttachment } from "@/lib/media";
import { uuid } from "@/lib/sync/engine";
import { GrowingTextarea, Thumb } from "./form/fields";
import { Icon } from "./icons";
import { Button, Pill, Sheet, cx, deviceWord, fmtBytes, fmtDate, fmtDateTime } from "./ui";

const pad = (n: number) => String(n).padStart(2, "0");
export const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export function ActionStatus({ a, pending }: { a: CorrectiveAction; pending?: boolean }) {
  if (pending) return <Pill tone="sky" icon="cloud-up">Closing</Pill>;
  if (a.status === "closed") return <Pill tone="ok" icon="check">Closed</Pill>;
  if (actionOverdue(a, todayYmd())) return <Pill tone="bad">Overdue</Pill>;
  return <Pill tone="warn">Open</Pill>;
}

/** "due Dec 5" / "overdue, Dec 3" / "closed Dec 4" */
export function dueText(a: CorrectiveAction) {
  if (a.status === "closed") return a.closedAt ? `closed ${fmtDate(a.closedAt)}` : "closed";
  if (!a.due) return "no due date";
  return actionOverdue(a, todayYmd()) ? `overdue, ${fmtDate(a.due)}` : `due ${fmtDate(a.due)}`;
}

/**
 * The order people work actions in. Open: overdue first, then by due date (no date last), newest raised first on a tie.
 * Closed: most recently closed first.
 */
export function sortActions(list: CorrectiveAction[]) {
  const today = todayYmd();
  const rank = (a: CorrectiveAction) => (a.status === "closed" ? 2 : actionOverdue(a, today) ? 0 : 1);
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.status === "closed"
        ? String(b.closedAt ?? "").localeCompare(String(a.closedAt ?? ""))
        : String(a.due ?? "9").localeCompare(String(b.due ?? "9")) || b.createdAt.localeCompare(a.createdAt)),
  );
}

/** Raised in the last day: worth a "New" mark on the assignee's lists. */
export function isNewAction(a: CorrectiveAction) {
  return a.status === "open" && Date.now() - new Date(a.createdAt).getTime() < 24 * 3600_000;
}

/** One action in a list. Tapping it opens the action sheet. */
export function ActionRow({ a, onOpen, showOwner = true }: { a: CorrectiveAction; onOpen: (a: CorrectiveAction) => void; showOwner?: boolean }) {
  const { employeeName, sync } = useApp();
  const pending = sync.items.some((i) => i.kind === "action" && i.refId === a.id && i.status !== "synced");
  const late = actionOverdue(a, todayYmd()) && !pending;
  return (
    <li>
      <button type="button" onClick={() => onOpen(a)} className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left" data-testid="action-row">
        <div className="min-w-0 flex-1">
          <div className={cx("line-clamp-2 text-[15px] leading-snug font-semibold", a.status === "closed" && "text-ink-2")}>
            {isNewAction(a) && !showOwner && <span className="label-mono mr-1.5 align-[1px] text-accent-ink">New</span>}
            {actionTitle(a)}
          </div>
          <div className="tnum truncate text-[13px] text-ink-3">
            {a.projectNumber}
            {showOwner ? ` · ${a.ownerId ? employeeName(a.ownerId) : "Unassigned"}` : ""} ·{" "}
            <span className={cx(late && "font-semibold text-bad")}>{pending ? "closing, waiting to send" : dueText(a)}</span>
          </div>
        </div>
        <Icon name="chev-r" size={18} className="shrink-0 text-ink-4" />
      </button>
    </li>
  );
}

export function ActionSheet({ action, onClose }: { action: CorrectiveAction | null; onClose: () => void }) {
  // Keep the last action on screen while the sheet slides away.
  const [last, setLast] = useState<CorrectiveAction | null>(action);
  if (action && action !== last) setLast(action);
  if (!last) return null;
  return <ActionSheetFor key={last.id} a={last} open={!!action} onClose={onClose} />;
}

type CloseDraft = { note: string; photos: Attachment[] };

function ActionSheetFor({ a, open, onClose }: { a: CorrectiveAction; open: boolean; onClose: () => void }) {
  const [draft, setDraft] = useState<CloseDraft>({ note: "", photos: [] });
  const set = (patch: Partial<CloseDraft>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <Sheet open={open} onClose={onClose} title="Corrective action" wide footer={<SheetFooter a={a} d={draft} onClose={onClose} />}>
      <ActionBody a={a} d={draft} set={set} />
    </Sheet>
  );
}

function useCanClose(a: CorrectiveAction) {
  const { me, dir } = useApp();
  return useMemo(() => {
    if (!me) return false;
    if (a.ownerId === me.id) return true;
    const project = dir?.projects.find((p) => p.id === a.projectId);
    const managed = dir?.divisions.filter((d) => d.managerId === me.id).map((d) => d.id) ?? [];
    return canReviseRecords(me) && !!project && canAccessProject(me, project, managed);
  }, [me, dir, a]);
}

function ActionBody({ a, d, set }: { a: CorrectiveAction; d: CloseDraft; set: (p: Partial<CloseDraft>) => void }) {
  const { employeeName, tiles, me, sync } = useApp();
  const canClose = useCanClose(a);
  const input = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const pending = sync.items.some((i) => i.kind === "action" && i.refId === a.id && i.status !== "synced");
  const t = findTemplate(a.templateId);
  const canOpenRecord = tiles.includes("records") || a.createdBy === me?.id;
  const late = actionOverdue(a, todayYmd());

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setAdding(true);
    const added: Attachment[] = [];
    for (const f of [...files].slice(0, 4 - d.photos.length)) added.push(await addAttachment(f, `action:${a.id}`, "photo"));
    set({ photos: [...d.photos, ...added] });
    setAdding(false);
    if (input.current) input.current.value = "";
  }

  return (
    <div data-testid="action-sheet">
      <div className="label-mono flex flex-wrap items-center gap-x-2">
        <span className="text-accent-ink">{a.projectNumber}</span>
        <span>·</span>
        <span className="truncate">{a.projectName}</span>
      </div>
      <h3 className="mt-2 text-[21px] leading-snug font-semibold tracking-[-0.015em]">{actionTitle(a)}</h3>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <ActionStatus a={a} pending={pending} />
      </div>

      <dl className="mt-5 divide-y divide-hair border-y border-hair text-[15px]">
        <Item label="Assigned to">{a.ownerId ? employeeName(a.ownerId) : "Nobody yet"}</Item>
        <Item label="Due">
          <span className={cx(late && "font-semibold text-bad")}>{a.due ? fmtDate(a.due, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "—"}</span>
        </Item>
        <Item label="Raised on">
          {t?.name ?? "Inspection"}, {fmtDate(a.formDate, { weekday: "short", month: "short", day: "numeric" })} by {a.createdByName}
          {canOpenRecord && (
            <Link href={`/forms/view/?id=${a.submissionId}`} className="ml-1.5 font-semibold text-ink underline decoration-hair-2 underline-offset-4 hover:decoration-ink">
              Open
            </Link>
          )}
        </Item>
        {a.note && <Item label="Inspector’s note">“{a.note}”</Item>}
        {a.photos.length > 0 && (
          <Item label="Before">
            <PhotoStrip photos={a.photos} />
          </Item>
        )}
      </dl>

      {a.status === "closed" && (
        <section className="mt-6" aria-labelledby="closed-h">
          <h4 id="closed-h" className="label-mono pb-2">
            Closed
          </h4>
          <div className="rounded-[14px] bg-ok-wash px-4 py-3.5 text-[15px] leading-snug text-[#0f4d31]">
            <div className="font-semibold">
              {a.closedByName}
              {a.closedAt ? <span className="tnum font-normal"> · {fmtDateTime(a.closedAt)}</span> : null}
            </div>
            {a.closeNote && <p className="mt-1 whitespace-pre-wrap">{a.closeNote}</p>}
          </div>
          {a.closePhotos.length > 0 && (
            <div className="mt-3">
              <div className="mb-1.5 text-[14px] font-medium text-ink-3">After</div>
              <PhotoStrip photos={a.closePhotos} />
            </div>
          )}
        </section>
      )}

      {a.status === "open" && pending && (
        <p className="mt-6 flex gap-2.5 rounded-[14px] bg-sky-wash px-4 py-3.5 text-[15px] leading-snug text-[#1d3c8f]" role="status">
          <Icon name="cloud-up" size={19} className="mt-0.5 shrink-0" />
          Closed on this {deviceWord()}. It sends when you have signal.
        </p>
      )}

      {a.status === "open" && !pending && canClose && (
        <section className="mt-7" aria-labelledby="close-h">
          <h4 id="close-h" className="text-[17px] font-semibold tracking-[-0.01em]">
            Close this action
          </h4>
          <p className="mt-0.5 text-[14.5px] text-ink-3">The inspection stays as it was signed. This goes on the action’s own record.</p>
          <label className="mt-4 block">
            <span className="mb-2 block text-[15px] font-medium">
              What was done <span className="text-accent-ink">*</span>
            </span>
            <GrowingTextarea className="field" rows={2} value={d.note} onChange={(e) => set({ note: e.target.value })} placeholder="e.g. Carts moved to the laydown room; stair 2 clear" data-testid="close-note" />
          </label>
          <div className="mt-4">
            <span className="mb-2 block text-[15px] font-medium">
              After photo {a.photos.length > 0 && <span className="text-accent-ink">*</span>}
            </span>
            {a.photos.length > 0 && d.photos.length === 0 && <p className="-mt-1 mb-2 text-[14px] text-ink-3">The inspector photographed this, so the close shows the fix.</p>}
            {d.photos.length > 0 && (
              <ul className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {d.photos.map((p) => (
                  <li key={p.id} className="relative">
                    <Thumb a={p} />
                    <button
                      type="button"
                      aria-label={`Remove ${p.name}`}
                      onClick={() => {
                        void blobs.delete(p.id);
                        set({ photos: d.photos.filter((x) => x.id !== p.id) });
                      }}
                      className="press absolute top-0.5 right-0.5 flex h-11 w-11 items-center justify-center rounded-full bg-ink/70 text-white backdrop-blur"
                    >
                      <Icon name="close" size={18} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {d.photos.length < 4 && (
              <>
                <input ref={input} type="file" accept="image/*" multiple className="sr-only" aria-label="After photo" onChange={(e) => addPhotos(e.target.files)} data-testid="close-photo" />
                <Button type="button" variant="secondary" size="lg" icon={adding ? undefined : "camera"} loading={adding} onClick={() => input.current?.click()}>
                  {d.photos.length ? "Add another photo" : "Take or add photo"}
                </Button>
              </>
            )}
            {d.photos.length > 0 && (
              <p className="mt-2 text-[13px] text-ink-4">
                Compressed on this {deviceWord()} · {fmtBytes(d.photos.reduce((n, p) => n + p.size, 0))} total
              </p>
            )}
          </div>
        </section>
      )}

      {a.status === "open" && !pending && !canClose && (
        <p className="mt-6 text-[14.5px] leading-snug text-ink-3">
          {a.ownerId ? employeeName(a.ownerId) : "The person assigned"} closes this, or the project’s superintendent or PM.
        </p>
      )}
    </div>
  );
}

function SheetFooter({ a, d, onClose }: { a: CorrectiveAction; d: CloseDraft; onClose: () => void }) {
  const { me, engine, toast, sync } = useApp();
  const canClose = useCanClose(a);
  const [busy, setBusy] = useState(false);
  const pending = sync.items.some((i) => i.kind === "action" && i.refId === a.id && i.status !== "synced");
  if (a.status !== "open" || pending || !canClose)
    return (
      <Button block size="lg" onClick={onClose}>
        Done
      </Button>
    );
  const needsPhoto = a.photos.length > 0 && d.photos.length === 0;
  async function close() {
    if (!engine || !me || !d.note.trim() || needsPhoto) return;
    setBusy(true);
    const payload: ActionClosePayload = {
      actionId: a.id,
      submissionId: a.submissionId,
      note: d.note.trim(),
      photos: d.photos,
      mediaIds: d.photos.map((p) => p.id),
      closedBy: me.id,
      closedByName: `${me.firstName} ${me.lastName}`,
    };
    await engine.enqueue({ kind: "action", refId: a.id, label: `Corrective action · ${a.projectNumber}`, projectId: a.projectId, payload, idempotencyKey: `act-${uuid()}`, ownerId: me.id });
    toast(navigator.onLine ? "Action closed" : `Closed on this ${deviceWord()}. It sends when you have signal.`, "ok");
    onClose();
  }
  return (
    <Button variant="primary" block size="lg" icon="check" disabled={!d.note.trim() || needsPhoto} loading={busy} onClick={close} data-testid="close-action">
      {needsPhoto && d.note.trim() ? "Add an after photo to close" : "Mark closed"}
    </Button>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-5">
      <dt className="text-[14px] font-medium text-ink-3 sm:pt-px">{label}</dt>
      <dd className="min-w-0 leading-snug text-ink">{children}</dd>
    </div>
  );
}

function PhotoStrip({ photos }: { photos: Attachment[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {photos.map((p) => (
        <li key={p.id}>
          <Thumb a={p} className="h-24 w-24" />
        </li>
      ))}
    </ul>
  );
}
