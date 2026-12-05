"use client";

import { useMemo, useState } from "react";
import { useApp } from "@/lib/app/store";
import type { Project } from "@/lib/data/types";
import { Icon } from "./icons";
import { Pill, Sheet, cx } from "./ui";

export const STATUS_LABEL: Record<Project["status"], string> = {
  preconstruction: "Precon",
  active: "Active",
  on_hold: "On hold",
  closed: "Closed",
};

export function ProjectPicker({ open, onClose, onPick, value }: { open: boolean; onClose: () => void; onPick: (p: Project) => void; value?: string | null }) {
  const { myProjects, me } = useApp();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return myProjects.filter((p) => !n || `${p.number} ${p.name} ${p.address.city}`.toLowerCase().includes(n));
  }, [myProjects, q]);
  const mine = list.filter((p) => me && (p.personnelIds.includes(me.id) || p.pmId === me.id || p.superintendentId === me.id));
  const other = list.filter((p) => !mine.includes(p));

  const row = (p: Project) => (
    <li key={p.id}>
      <button
        type="button"
        onClick={() => {
          onPick(p);
          onClose();
        }}
        className="flex min-h-[68px] w-full items-center gap-3 py-3 text-left"
        aria-current={p.id === value ? "true" : undefined}
      >
        <span className="w-[62px] shrink-0 font-mono text-[13px] font-medium text-ink-3">{p.number}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] leading-snug font-semibold">{p.name}</span>
          <span className="block text-[14px] text-ink-3">
            {p.address.city}, {p.address.state}
            {p.status !== "active" && <> · {STATUS_LABEL[p.status]}</>}
          </span>
        </span>
        <span className={cx("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", p.id === value ? "bg-ink text-white" : "")}>
          {p.id === value && <Icon name="check" size={16} strokeWidth={2.5} />}
        </span>
      </button>
    </li>
  );

  return (
    <Sheet open={open} onClose={onClose} title="Choose project">
      {myProjects.length > 6 && (
        <div className="relative mb-3">
          <Icon name="search" size={20} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-4" />
          <input className="field pl-11" placeholder="Number, name or city" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
        </div>
      )}
      {mine.length > 0 && (
        <>
          <div className="label-mono pt-2 pb-1">Assigned to you</div>
          <ul className="divide-y divide-hair">{mine.map(row)}</ul>
        </>
      )}
      {other.length > 0 && (
        <>
          <div className="label-mono pt-5 pb-1">{mine.length ? "Other projects you can see" : "Projects"}</div>
          <ul className="divide-y divide-hair">{other.map(row)}</ul>
        </>
      )}
      {list.length === 0 && <p className="py-8 text-center text-ink-3">No matching projects.</p>}
    </Sheet>
  );
}

export function ProjectStatus({ status }: { status: Project["status"] }) {
  const tone = status === "active" ? "ok" : status === "closed" ? "neutral" : status === "on_hold" ? "warn" : "sky";
  return <Pill tone={tone}>{STATUS_LABEL[status]}</Pill>;
}
