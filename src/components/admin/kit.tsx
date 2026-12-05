"use client";

// Small building blocks shared by the admin, library and toolbox screens.

import { useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Button, Empty, Sheet, cx } from "@/components/ui";
import { useApp } from "@/lib/app/store";
import type { Tile } from "@/lib/data/types";

/** Renders children only for people holding one of the tiles. */
export function TileGuard({ tiles, children }: { tiles: Tile[]; children: ReactNode }) {
  const { tiles: mine } = useApp();
  if (!tiles.some((t) => mine.includes(t)))
    return (
      <Empty icon="locked" title="You don’t have access">
        An administrator can turn this on for your role in People &amp; access.
      </Empty>
    );
  return <>{children}</>;
}

export function SearchInput({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <div className="relative min-w-0 flex-1">
      <Icon name="search" size={20} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-4" />
      <input className="field" style={{ paddingLeft: 44, paddingRight: 44 }} type="search" placeholder={placeholder} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-ink/[0.05]"
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  );
}

/** Underlined text tabs. */
export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar -mx-5 flex gap-6 overflow-x-auto border-b border-hair px-5 lg:mx-0 lg:px-0">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            type="button"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cx(
              "relative flex h-12 shrink-0 items-center gap-1.5 text-[15px] font-semibold transition-colors",
              on ? "text-ink" : "text-ink-3 hover:text-ink",
            )}
          >
            {o.label}
            {o.count !== undefined && <span className="tnum font-mono text-[12px] font-medium text-ink-4">{o.count}</span>}
            {on && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-ink" />}
          </button>
        );
      })}
    </div>
  );
}

/** Horizontal filter chips: one choice, "All" first. */
export function FilterRow({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cx(
              "press inline-flex h-11 shrink-0 items-center rounded-full px-4 text-[14.5px] font-semibold",
              on ? "bg-ink text-white" : "bg-surface text-ink-2 shadow-[inset_0_0_0_1px_var(--color-hair-2)] hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Confirm dialog for destructive actions. */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; body: ReactNode; action: string; run: () => Promise<void> | void } | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = (title: string, body: ReactNode, action: string, run: () => Promise<void> | void) => setState({ title, body, action, run });
  const node = (
    <Sheet
      open={!!state}
      onClose={() => !busy && setState(null)}
      title={state?.title}
      footer={
        <div className="flex gap-2">
          <Button block size="lg" onClick={() => setState(null)} disabled={busy}>
            Cancel
          </Button>
          <Button
            block
            size="lg"
            variant="primary"
            className="bg-bad hover:bg-[#a22f23]"
            loading={busy}
            onClick={async () => {
              if (!state) return;
              setBusy(true);
              try {
                await state.run();
              } finally {
                setBusy(false);
                setState(null);
              }
            }}
          >
            {state?.action}
          </Button>
        </div>
      }
    >
      <div className="pb-2 text-[16px] leading-relaxed text-ink-2">{state?.body}</div>
    </Sheet>
  );
  return { ask, node };
}

/** Two-column label/value line used in detail panes. */
export function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="text-[14.5px] text-ink-3">{label}</dt>
      <dd className="min-w-0 text-right text-[15px] font-medium text-ink">{children}</dd>
    </div>
  );
}

export function errText(e: unknown, fallback = "Something went wrong") {
  return e instanceof Error ? e.message : fallback;
}

/** A text input bound to a string, with label. */
export function TextInput({
  label,
  value,
  onChange,
  type = "text",
  required,
  placeholder,
  help,
  inputMode,
  autoComplete,
  id,
  mono,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
  help?: ReactNode;
  inputMode?: "text" | "email" | "tel" | "numeric" | "decimal";
  autoComplete?: string;
  id?: string;
  mono?: boolean;
}) {
  const fid = id ?? `f-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="min-w-0">
      <label htmlFor={fid} className="mb-2 block text-[15px] font-medium text-ink">
        {label}
        {required && <span className="ml-1 text-accent-ink">*</span>}
      </label>
      <input
        id={fid}
        className={cx("field", mono && "font-mono")}
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
      />
      {help && <p className="mt-2 text-[14px] leading-snug text-ink-3">{help}</p>}
    </div>
  );
}

export function SelectInput({
  label,
  value,
  onChange,
  options,
  required,
  help,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  required?: boolean;
  help?: ReactNode;
}) {
  const fid = `s-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="min-w-0">
      <label htmlFor={fid} className="mb-2 block text-[15px] font-medium text-ink">
        {label}
        {required && <span className="ml-1 text-accent-ink">*</span>}
      </label>
      <select id={fid} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {help && <p className="mt-2 text-[14px] leading-snug text-ink-3">{help}</p>}
    </div>
  );
}

/** Section heading inside an edit form. */
export function FormSection({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-hair py-7 first:border-t-0 first:pt-2 lg:grid lg:grid-cols-[220px_1fr] lg:gap-10">
      <div className="mb-5 lg:mb-0">
        <h2 className="text-[16px] font-semibold tracking-[-0.01em]">{title}</h2>
        {description && <p className="mt-1 text-[14px] leading-snug text-ink-3">{description}</p>}
      </div>
      <div className="min-w-0 space-y-5">{children}</div>
    </section>
  );
}

export function Avatar({ first, last, muted }: { first: string; last: string; muted?: boolean }) {
  return (
    <span
      className={cx(
        "flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-mono text-[12.5px] font-semibold",
        muted ? "bg-ink/[0.06] text-ink-3" : "bg-ink text-white",
      )}
      aria-hidden="true"
    >
      {(first[0] ?? "").toUpperCase()}
      {(last[0] ?? "").toUpperCase()}
    </span>
  );
}
