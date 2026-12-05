"use client";

// One renderer for every field type in the template schema. Screens never hand-build a form.

import { useEffect, useMemo, useRef, useState } from "react";
import { computeValue, computedWarning, checklistLabels, rowId } from "@/lib/forms/engine";
import type { ChecklistAnswer, ChecklistField, Field, FormTemplate, TableField, TableRow } from "@/lib/forms/schema";
import type { Attachment, Employee, FormValues, ToolboxTopic } from "@/lib/data/types";
import { Icon } from "../icons";
import { Button, Checkbox, Chips, FieldShell, Segmented, Sheet, Spinner, cx, fmtBytes } from "../ui";
import { useMediaUrl } from "./media";

export interface FieldEnv {
  template: FormTemplate;
  values: FormValues;
  attachments: Attachment[];
  employees: Employee[];
  /** Personnel assigned to the project, shown first in personnel pickers. */
  assigned: string[];
  topics: ToolboxTopic[];
  addFiles: (field: Field, files: File[], kind: "photo" | "file") => Promise<void>;
  removeAttachment: (id: string) => void;
}

export function FieldInput({ field, value, onChange, error, env }: { field: Field; value: unknown; onChange: (v: unknown) => void; error?: string | null; env: FieldEnv }) {
  const id = `f-${field.id}`;
  const shell = (children: React.ReactNode, trailing?: React.ReactNode) => (
    <FieldShell id={field.id} label={field.label} help={field.help} error={error} required={field.required} htmlFor={id} trailing={trailing}>
      {children}
    </FieldShell>
  );

  switch (field.type) {
    case "info":
      return (
        <div
          id={field.id}
          className={cx(
            "flex gap-3 rounded-[14px] px-4 py-3.5 text-[15px] leading-relaxed",
            field.tone === "warning" ? "bg-warn-wash text-[#5f3b03]" : "bg-ink/[0.04] text-ink-2",
          )}
        >
          <Icon name={field.tone === "warning" ? "alert" : "file"} size={20} className="mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold">{field.label}</div>
            {field.help && <div className="mt-0.5">{field.help}</div>}
          </div>
        </div>
      );

    case "text":
      return shell(
        <input
          id={id}
          className="field"
          value={(value as string) ?? ""}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          aria-invalid={!!error || undefined}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
        />,
      );

    case "textarea":
      return shell(
        <textarea
          id={id}
          className="field"
          rows={3}
          value={(value as string) ?? ""}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          aria-invalid={!!error || undefined}
          onChange={(e) => onChange(e.target.value)}
        />,
      );

    case "number":
      return shell(
        <div className="relative">
          <input
            id={id}
            className="field tnum"
            style={field.unit ? { paddingRight: 56 } : undefined}
            inputMode="decimal"
            value={typeof value === "number" ? String(value) : ((value as string) ?? "")}
            aria-invalid={!!error || undefined}
            onChange={(e) => {
              const raw = e.target.value.replace(/[^\d.-]/g, "");
              onChange(raw === "" ? undefined : Number.isNaN(Number(raw)) ? raw : Number(raw));
            }}
          />
          {field.unit && <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-[15px] text-ink-3">{field.unit}</span>}
        </div>,
      );

    case "date":
    case "time":
    case "datetime":
      return shell(
        <input
          id={id}
          type={field.type === "datetime" ? "datetime-local" : field.type}
          className="field tnum"
          value={(value as string) ?? ""}
          aria-invalid={!!error || undefined}
          onChange={(e) => onChange(e.target.value)}
        />,
      );

    case "select":
      return shell(
        <select id={id} className="field" value={(value as string) ?? ""} aria-invalid={!!error || undefined} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">Choose…</option>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>,
      );

    case "radio":
      return shell(
        <Segmented
          name={field.label}
          value={(value as string) ?? null}
          options={field.options}
          onChange={onChange}
          columns={field.options.length <= 3 ? field.options.length : field.options.length === 4 ? 2 : 1}
          invalid={!!error}
        />,
      );

    case "yesno":
      return shell(
        <Segmented<"yes" | "no">
          name={field.label}
          value={value === true ? "yes" : value === false ? "no" : null}
          options={[
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ]}
          onChange={(v) => onChange(v === "yes")}
          invalid={!!error}
        />,
      );

    case "multiselect":
      return shell(<Chips label={field.label} value={(value as string[]) ?? []} options={field.options} onChange={onChange} />);

    case "checklist":
      return shell(<Checklist field={field} value={(value as Record<string, ChecklistAnswer>) ?? {}} onChange={onChange} invalid={!!error} />);

    case "table":
      return shell(<TableInput field={field} rows={(value as TableRow[]) ?? []} onChange={onChange} />);

    case "personnel":
      return shell(<PersonnelInput value={(value as string[]) ?? []} onChange={onChange} env={env} label={field.label} />, <Count n={((value as string[]) ?? []).length} />);

    case "topic":
      return shell(<TopicInput value={(value as string) ?? ""} onChange={onChange} topics={env.topics} invalid={!!error} />);

    case "photos":
    case "files":
      return shell(
        <MediaInput field={field} ids={(value as string[]) ?? []} env={env} />,
        <span className="tnum text-[13px] text-ink-4">
          {((value as string[]) ?? []).length}/{field.max}
        </span>,
      );

    case "computed": {
      const v = computeValue(env.template, field, env.values);
      const warn = computedWarning(env.template, field, env.values);
      return (
        <div id={field.id} className="flex items-center justify-between gap-4 border-y border-hair py-3.5">
          <span className="text-[15px] font-medium text-ink-2">{field.label}</span>
          <span className="flex items-center gap-2">
            {warn && (
              <span className="inline-flex h-6 items-center gap-1 rounded-full bg-bad-wash px-2.5 text-[12.5px] font-semibold text-bad">
                <Icon name="alert" size={14} strokeWidth={2} />
                {field.warnLabel ?? "Check"}
              </span>
            )}
            <span className="tnum text-[22px] font-semibold tracking-[-0.02em]">
              {v === null ? "—" : v.toLocaleString("en-US")}
              {v !== null && field.unit && <span className="ml-1 text-[15px] font-medium text-ink-3">{field.unit}</span>}
            </span>
          </span>
        </div>
      );
    }
  }
}

function Count({ n }: { n: number }) {
  return <span className="tnum text-[13px] text-ink-4">{n} selected</span>;
}

/* ---------- checklist ---------- */

function Checklist({ field, value, onChange, invalid }: { field: ChecklistField; value: Record<string, ChecklistAnswer>; onChange: (v: unknown) => void; invalid: boolean }) {
  const labels = checklistLabels(field);
  const opts = [
    { value: "pass" as const, label: labels.pass },
    { value: "fail" as const, label: labels.fail },
    ...(field.noNa ? [] : [{ value: "na" as const, label: labels.na }]),
  ];
  const unanswered = field.items.filter((i) => !value[i.id]?.r);
  const set = (id: string, a: ChecklistAnswer) => onChange({ ...value, [id]: a });
  return (
    <div>
      <ol className="divide-y divide-hair border-y border-hair">
        {field.items.map((item, n) => {
          const a = value[item.id] ?? { r: null };
          const needsNote = a.r === "fail" && field.noteOnFail && !a.note?.trim();
          return (
            <li key={item.id} className="py-4" data-checklist-item={item.id}>
              <div className="mb-3 flex gap-3">
                <span className="tnum w-6 shrink-0 pt-px font-mono text-[12.5px] text-ink-4">{String(n + 1).padStart(2, "0")}</span>
                <div className="min-w-0">
                  <div className="text-[16px] leading-snug font-medium">{item.label}</div>
                  {item.help && <div className="mt-0.5 text-[14px] text-ink-3">{item.help}</div>}
                </div>
              </div>
              <div className="pl-9">
                <Segmented
                  name={item.label}
                  value={a.r}
                  options={opts}
                  size="md"
                  tones={{ pass: "ok", fail: "bad" }}
                  invalid={invalid && !a.r}
                  onChange={(r) => set(item.id, { ...a, r })}
                />
                {a.r === "fail" && (
                  <textarea
                    className="field mt-2.5"
                    rows={2}
                    placeholder={field.noteOnFail ? "What’s wrong, and what was done about it (required)" : "Note"}
                    aria-label={`Note for ${item.label}`}
                    aria-invalid={(invalid && needsNote) || undefined}
                    value={a.note ?? ""}
                    onChange={(e) => set(item.id, { ...a, note: e.target.value })}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {unanswered.length > 1 && (
        <button
          type="button"
          className="press mt-3 inline-flex h-11 items-center gap-2 rounded-full px-3.5 text-[14.5px] font-semibold text-ok hover:bg-ok-wash"
          onClick={() => onChange({ ...value, ...Object.fromEntries(unanswered.map((i) => [i.id, { r: "pass" }])) })}
        >
          <Icon name="check" size={18} strokeWidth={2.2} /> Mark {unanswered.length} remaining {labels.pass.toLowerCase()}
        </button>
      )}
    </div>
  );
}

/* ---------- table ---------- */

function TableInput({ field, rows, onChange }: { field: TableField; rows: TableRow[]; onChange: (v: unknown) => void }) {
  const update = (i: number, patch: Partial<TableRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div>
      {rows.length > 0 && (
        <ol className="space-y-3">
          {rows.map((row, i) => (
            <li key={row._id} className="rounded-[14px] bg-surface p-3.5 shadow-[0_0_0_1px_var(--color-hair)]">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="label-mono">Row {i + 1}</span>
                <button
                  type="button"
                  aria-label={`Remove row ${i + 1}`}
                  onClick={() => onChange(rows.filter((_, j) => j !== i))}
                  className="press -my-1.5 -mr-1.5 flex h-10 w-10 items-center justify-center rounded-full text-ink-3 hover:bg-bad-wash hover:text-bad"
                >
                  <Icon name="trash" size={19} />
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {field.columns.map((c) => (
                  <label key={c.id} className={cx("block min-w-0", field.columns.length % 2 === 1 && c === field.columns[0] && "sm:col-span-2")}>
                    <span className="mb-1 block text-[13px] font-medium text-ink-3">
                      {c.label}
                      {c.required && <span className="text-accent-ink"> *</span>}
                    </span>
                    {c.type === "select" ? (
                      <select className="field field-sm" value={row[c.id] ?? ""} onChange={(e) => update(i, { [c.id]: e.target.value })}>
                        <option value="">Choose…</option>
                        {c.options?.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="field field-sm"
                        inputMode={c.type === "number" ? "decimal" : undefined}
                        value={row[c.id] ?? ""}
                        onChange={(e) => update(i, { [c.id]: e.target.value })}
                      />
                    )}
                  </label>
                ))}
              </div>
            </li>
          ))}
        </ol>
      )}
      <Button type="button" variant="secondary" icon="plus" className={cx(rows.length > 0 && "mt-3")} onClick={() => onChange([...rows, { _id: rowId() }])}>
        {field.addLabel}
      </Button>
    </div>
  );
}

/* ---------- personnel ---------- */

function PersonnelInput({ value, onChange, env, label }: { value: string[]; onChange: (v: unknown) => void; env: FieldEnv; label: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const byId = useMemo(() => new Map(env.employees.map((e) => [e.id, e])), [env.employees]);
  const listed = useMemo(() => {
    const ids = [...env.assigned];
    for (const id of value) if (!ids.includes(id)) ids.push(id);
    return ids.map((id) => byId.get(id)).filter(Boolean) as Employee[];
  }, [env.assigned, value, byId]);
  const others = useMemo(() => {
    const n = q.trim().toLowerCase();
    return env.employees.filter((e) => e.active && !listed.includes(e) && (!n || `${e.firstName} ${e.lastName} ${e.employeeNumber} ${e.trade ?? ""}`.toLowerCase().includes(n)));
  }, [env.employees, listed, q]);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div>
      <ul className="divide-y divide-hair border-y border-hair" aria-label={label}>
        {listed.map((e) => (
          <li key={e.id}>
            <Checkbox checked={value.includes(e.id)} onChange={() => toggle(e.id)}>
              <span className="min-w-0 flex-1 py-1">
                <span className="block text-[16px] leading-tight font-medium">
                  {e.firstName} {e.lastName}
                </span>
                <span className="block text-[13.5px] text-ink-3">
                  <span className="font-mono text-[12.5px]">#{e.employeeNumber}</span> · {e.trade ?? e.title}
                  {!env.assigned.includes(e.id) && " · added"}
                </span>
              </span>
            </Checkbox>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-1">
        <button type="button" onClick={() => setOpen(true)} className="press inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[14.5px] font-semibold text-ink-2 hover:bg-ink/[0.05]">
          <Icon name="plus" size={18} /> Add someone not on the crew list
        </button>
        {listed.length > 1 && (
          <button
            type="button"
            onClick={() => onChange(value.length === listed.length ? [] : listed.map((e) => e.id))}
            className="press inline-flex h-11 items-center rounded-full px-3 text-[14.5px] font-semibold text-ink-3 hover:bg-ink/[0.05]"
          >
            {value.length === listed.length ? "Clear all" : "Select all"}
          </button>
        )}
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Add people">
        <input className="field mb-3" placeholder="Name, number or trade" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search employees" data-autofocus />
        <ul className="divide-y divide-hair">
          {others.slice(0, 60).map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className="flex min-h-[56px] w-full items-center gap-3 py-2 text-left"
                onClick={() => {
                  onChange([...value, e.id]);
                  setQ("");
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-medium">
                    {e.firstName} {e.lastName}
                  </span>
                  <span className="block text-[13.5px] text-ink-3">{e.trade ?? e.title}</span>
                </span>
                <Icon name="plus" size={20} className="text-ink-3" />
              </button>
            </li>
          ))}
          {others.length === 0 && <li className="py-8 text-center text-ink-3">No one else matches.</li>}
        </ul>
      </Sheet>
    </div>
  );
}

/* ---------- toolbox topic ---------- */

function TopicInput({ value, onChange, topics, invalid }: { value: string; onChange: (v: unknown) => void; topics: ToolboxTopic[]; invalid: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const topic = topics.find((t) => t.id === value);
  const active = topics.filter((t) => t.active && (!q.trim() || `${t.title} ${t.category}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <div>
      {topic ? (
        <div className="rounded-[14px] bg-surface p-4 shadow-[0_0_0_1px_var(--color-hair)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="label-mono">{topic.category}</div>
              <div className="mt-1 text-[18px] leading-snug font-semibold tracking-[-0.01em]">{topic.title}</div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
              Change
            </Button>
          </div>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{topic.summary}</p>
          <ol className="mt-3 space-y-2 border-t border-hair pt-3">
            {topic.points.map((p, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-snug">
                <span className="tnum w-5 shrink-0 font-mono text-[12.5px] leading-[22px] text-accent-ink">{i + 1}</span>
                {p}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <Button variant="secondary" block size="lg" icon="toolbox" onClick={() => setOpen(true)} className={cx("justify-start", invalid && "shadow-[inset_0_0_0_1px_var(--color-bad)]")}>
          Choose a topic
        </Button>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Toolbox topics">
        <input className="field mb-3" placeholder="Search topics" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search topics" />
        <ul className="divide-y divide-hair">
          {active.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left"
                onClick={() => {
                  onChange(t.id);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] leading-snug font-medium">{t.title}</span>
                  <span className="block text-[13.5px] text-ink-3">{t.category}</span>
                </span>
                {t.id === value && <Icon name="check" size={20} />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}

/* ---------- photos and files ---------- */

function MediaInput({ field, ids, env }: { field: Field & { type: "photos" | "files"; max: number }; ids: string[]; env: FieldEnv }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const items = ids.map((id) => env.attachments.find((a) => a.id === id)).filter(Boolean) as Attachment[];
  const photo = field.type === "photos";
  const full = ids.length >= field.max;

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    try {
      await env.addFiles(field, [...list].slice(0, field.max - ids.length), photo ? "photo" : "file");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div>
      {photo ? (
        items.length > 0 && (
          <ul className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {items.map((a) => (
              <li key={a.id} className="relative">
                <Thumb a={a} />
                <button
                  type="button"
                  onClick={() => env.removeAttachment(a.id)}
                  aria-label={`Remove ${a.name}`}
                  className="press absolute top-1 right-1 flex h-9 w-9 items-center justify-center rounded-full bg-ink/70 text-white backdrop-blur"
                >
                  <Icon name="close" size={18} />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (
        items.length > 0 && (
          <ul className="mb-3 divide-y divide-hair border-y border-hair">
            {items.map((a) => (
              <li key={a.id} className="flex min-h-[56px] items-center gap-3">
                <Icon name={a.mimeType === "application/pdf" ? "pdf" : "file"} size={22} className="text-ink-3" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{a.name}</span>
                  <span className="text-[13px] text-ink-3">{fmtBytes(a.size)}</span>
                </span>
                <button type="button" onClick={() => env.removeAttachment(a.id)} aria-label={`Remove ${a.name}`} className="press flex h-11 w-11 items-center justify-center rounded-full text-ink-3 hover:text-bad">
                  <Icon name="trash" size={19} />
                </button>
              </li>
            ))}
          </ul>
        )
      )}
      {!full && (
        <>
          <input
            ref={input}
            type="file"
            className="sr-only"
            accept={photo ? "image/*" : undefined}
            multiple={field.max - ids.length > 1}
            onChange={(e) => onFiles(e.target.files)}
            aria-label={field.label}
            data-testid={`file-${field.id}`}
          />
          <Button type="button" variant="secondary" size="lg" icon={busy ? undefined : photo ? "camera" : "clip"} loading={busy} onClick={() => input.current?.click()}>
            {photo ? (items.length ? "Add another photo" : "Take or add photo") : "Attach file"}
          </Button>
        </>
      )}
      {photo && items.length > 0 && <p className="mt-2 text-[13px] text-ink-4">Compressed on this phone · {fmtBytes(items.reduce((a, b) => a + b.size, 0))} total</p>}
    </div>
  );
}

export function Thumb({ a, className }: { a: Attachment; className?: string }) {
  const url = useMediaUrl(a.id);
  return (
    <div className={cx("aspect-square overflow-hidden rounded-[12px] bg-paper-2", className)}>
      {url ? <img src={url} alt={a.caption ?? a.name} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-ink-4"><Spinner /></div>}
    </div>
  );
}

/** Keeps a ref'd callback stable across renders without re-subscribing. */
export function useLatest<T>(v: T) {
  const r = useRef(v);
  useEffect(() => {
    r.current = v;
  });
  return r;
}
