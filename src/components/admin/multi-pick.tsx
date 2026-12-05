"use client";

// Searchable multi-select list for people and projects. Selected items sit on top as removable chips.

import { useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { Checkbox, cx } from "@/components/ui";

export interface PickItem {
  id: string;
  label: string;
  meta?: string;
  lead?: string;
}

export function MultiPick({
  items,
  value,
  onChange,
  label,
  placeholder = "Search",
  emptyText = "Nothing selected",
  maxHeight = 320,
}: {
  items: PickItem[];
  value: string[];
  onChange: (v: string[]) => void;
  label: string;
  placeholder?: string;
  emptyText?: string;
  maxHeight?: number;
}) {
  const [q, setQ] = useState("");
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase();
    return items.filter((i) => !n || `${i.lead ?? ""} ${i.label} ${i.meta ?? ""}`.toLowerCase().includes(n));
  }, [items, q]);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <div role="group" aria-label={label}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {value.length === 0 && <span className="text-[14px] text-ink-4">{emptyText}</span>}
        {value.map((id) => {
          const i = byId.get(id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => toggle(id)}
              className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-ink/[0.06] pr-2 pl-3 text-[14px] font-medium text-ink hover:bg-ink/[0.1]"
              aria-label={`Remove ${i?.label ?? id}`}
            >
              {i?.lead && <span className="font-mono text-[12px] text-ink-3">{i.lead}</span>}
              {i?.label ?? id}
              <Icon name="close" size={15} className="text-ink-3" />
            </button>
          );
        })}
      </div>
      <div className="overflow-hidden rounded-[12px] border border-hair-2 bg-surface">
        <div className="relative border-b border-hair">
          <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-4" />
          <input
            className="h-12 w-full bg-transparent pr-3 pl-10 text-[16px] outline-none placeholder:text-ink-4 lg:text-[15px]"
            placeholder={placeholder}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={`Search ${label.toLowerCase()}`}
          />
        </div>
        <ul className="scroll-thin divide-y divide-hair overflow-y-auto overscroll-contain px-3.5" style={{ maxHeight }}>
          {filtered.map((i) => (
            <li key={i.id}>
              <Checkbox checked={value.includes(i.id)} onChange={() => toggle(i.id)} label={i.label}>
                <span className="min-w-0 flex-1 py-1.5">
                  <span className="flex items-baseline gap-2">
                    {i.lead && <span className="shrink-0 font-mono text-[12.5px] text-ink-3">{i.lead}</span>}
                    <span className={cx("truncate text-[15px] font-medium")}>{i.label}</span>
                  </span>
                  {i.meta && <span className="block truncate text-[13px] text-ink-3">{i.meta}</span>}
                </span>
              </Checkbox>
            </li>
          ))}
          {filtered.length === 0 && <li className="py-4 text-center text-[14px] text-ink-3">No matches</li>}
        </ul>
      </div>
    </div>
  );
}
