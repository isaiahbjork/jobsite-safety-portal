"use client";

// One renderer for every field type in the template schema. Screens never hand-build a form.

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type TextareaHTMLAttributes } from "react";
import { computeValue, computedBlocked, computedWarning, checklistLabels, rowId } from "@/lib/forms/engine";
import type { ChecklistAnswer, ChecklistField, Field, FormTemplate, TableField, TableRow } from "@/lib/forms/schema";
import type { Attachment, Employee, FormValues, ToolboxTopic } from "@/lib/data/types";
import { Icon } from "../icons";
import { Button, Checkbox, Chips, FieldShell, Segmented, Sheet, Spinner, cx, deviceWord, fmtBytes } from "../ui";
import { useMediaUrl } from "./media";
import { findTemplate } from "@/lib/forms/templates";

export interface FieldEnv {
  template: FormTemplate;
  values: FormValues;
  attachments: Attachment[];
  employees: Employee[];
  /** Personnel assigned to the project, shown first in personnel pickers. */
  assigned: string[];
  topics: ToolboxTopic[];
  addFiles: (field: Field, files: File[], kind: "photo" | "file") => Promise<void>;
  /** Store photos for a checklist item; returns the new attachment ids. */
  capture: (fieldKey: string, files: File[]) => Promise<string[]>;
  removeAttachment: (id: string) => void;
}

export function FieldInput({
  field,
  value,
  onChange,
  error,
  env,
  sectionTitle,
}: {
  field: Field;
  value: unknown;
  onChange: (v: unknown) => void;
  error?: string | null;
  env: FieldEnv;
  sectionTitle?: string;
}) {
  const id = `f-${field.id}`;
  const described = error || field.help ? `${id}-msg` : undefined;
  // A checklist that is the whole section doesn't need its title printed twice.
  const label = sectionTitle && field.label.toLowerCase() === sectionTitle.toLowerCase() ? <span className="sr-only">{field.label}</span> : field.label;
  const shell = (children: React.ReactNode, trailing?: React.ReactNode) => (
    <FieldShell id={field.id} label={label} help={field.help} error={error} required={field.required && typeof label === "string"} htmlFor={id} trailing={trailing}>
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
            {field.startForms && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {field.startForms.map((t) => (
                  <Link key={t} href={`/forms/new/?t=${t}`} className="press inline-flex h-11 items-center gap-1.5 rounded-full bg-surface px-4 text-[14.5px] font-semibold text-ink shadow-[inset_0_0_0_1.5px_var(--color-hair-2)]">
                    <Icon name="plus" size={17} /> {findTemplate(t)?.name ?? t}
                  </Link>
                ))}
              </div>
            )}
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
          aria-describedby={described}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
        />,
      );

    case "textarea":
      return shell(
        <GrowingTextarea
          id={id}
          className="field"
          rows={3}
          value={(value as string) ?? ""}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          aria-invalid={!!error || undefined}
          aria-describedby={described}
          onChange={(e) => onChange(e.target.value)}
        />,
      );

    case "number":
      return shell(<NumberInput id={id} field={field} value={value} onChange={onChange} invalid={!!error} described={described} />);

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
          aria-describedby={described}
          onChange={(e) => onChange(e.target.value)}
        />,
      );

    case "select":
      return shell(
        <select id={id} className="field" value={(value as string) ?? ""} aria-invalid={!!error || undefined} aria-describedby={described} onChange={(e) => onChange(e.target.value || undefined)}>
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
          columns={field.options.length <= 3 ? field.options.length : 2}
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
      return shell(<Checklist field={field} value={(value as Record<string, ChecklistAnswer>) ?? {}} onChange={onChange} invalid={!!error} env={env} />);

    case "table":
      return shell(<TableInput field={field} rows={(value as TableRow[]) ?? []} onChange={onChange} env={env} />);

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
      const blocked = computedBlocked(env.template, field, env.values);
      return (
        <div id={field.id} className="border-y border-hair py-3.5">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[15px] font-medium text-ink-2">{field.label}</span>
            <span className={cx("tnum text-[22px] font-semibold tracking-[-0.02em] whitespace-nowrap", (warn || blocked) && "text-bad")}>
              {v === null ? "—" : v.toLocaleString("en-US")}
              {v !== null && field.unit && <span className="ml-1 text-[15px] font-medium text-ink-3">{field.unit}</span>}
            </span>
          </div>
          {(blocked || warn) && (
            <p className={cx("mt-2 flex gap-2 text-[14.5px] leading-snug font-medium", blocked ? "rounded-[12px] bg-bad-wash px-3 py-2.5 text-[#7a2117]" : "text-bad")} role={blocked ? "alert" : undefined}>
              <Icon name="alert" size={17} strokeWidth={2} className="mt-px shrink-0" />
              {blocked ? field.blockLabel ?? "Over the limit" : field.warnLabel ?? "Check"}
            </p>
          )}
        </div>
      );
    }
  }
}

/** Keeps what was typed ("7.", "-", "0.0") while editing; stores a number once it parses. */
function NumberInput({
  id,
  field,
  value,
  onChange,
  invalid,
  described,
}: {
  id: string;
  field: Field & { type: "number" };
  value: unknown;
  onChange: (v: unknown) => void;
  invalid: boolean;
  described?: string;
}) {
  const [text, setText] = useState(typeof value === "number" ? String(value) : "");
  useEffect(() => {
    // Sync when the value changes from outside (reload, revision), not while typing.
    if (typeof value === "number" && Number(text) !== value) setText(String(value));
    if (value === undefined && text !== "" && !/^-?\.?$/.test(text)) setText("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const step = field.step ?? 1;
  const bump = (d: number) => {
    const n = (typeof value === "number" ? value : 0) + d;
    const clamped = Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, Math.round(n / step) * step));
    setText(String(clamped));
    onChange(clamped);
  };
  const stepper = field.step !== undefined && field.step < 1;
  return (
    <div className="flex gap-2">
      {stepper && (
        <button type="button" aria-label={`Decrease ${field.label}`} onClick={() => bump(-step)} className="press flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[12px] bg-surface shadow-[inset_0_0_0_1.5px_var(--color-hair-2)]">
          <Icon name="minus" size={22} />
        </button>
      )}
      <div className="relative min-w-0 flex-1">
        <input
          id={id}
          className={cx("field tnum", stepper && "text-center")}
          style={field.unit ? { paddingRight: 56 } : undefined}
          inputMode="decimal"
          value={text}
          aria-invalid={invalid || undefined}
          aria-describedby={described}
          onChange={(e) => {
            const raw = e.target.value.replace(",", ".").replace(/[^\d.-]/g, "");
            setText(raw);
            if (raw === "" || raw === "-" || raw === ".") return onChange(undefined);
            const n = Number(raw);
            if (!Number.isNaN(n)) onChange(n);
          }}
          onBlur={() => typeof value === "number" && setText(String(value))}
        />
        {field.unit && <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-[15px] text-ink-3">{field.unit}</span>}
      </div>
      {stepper && (
        <button type="button" aria-label={`Increase ${field.label}`} onClick={() => bump(step)} className="press flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[12px] bg-surface shadow-[inset_0_0_0_1.5px_var(--color-hair-2)]">
          <Icon name="plus" size={22} />
        </button>
      )}
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <span className="tnum text-[13px] text-ink-4">{n} selected</span>;
}

/* ---------- checklist ---------- */

function Checklist({ field, value, onChange, invalid, env }: { field: ChecklistField; value: Record<string, ChecklistAnswer>; onChange: (v: unknown) => void; invalid: boolean; env: FieldEnv }) {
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
                  size="lg"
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
                {a.r === "fail" && <ItemPhotos fieldKey={`${field.id}.${item.id}`} ids={a.photos ?? []} env={env} onChange={(photos) => set(item.id, { ...a, photos })} />}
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

function ItemPhotos({ fieldKey, ids, env, onChange }: { fieldKey: string; ids: string[]; env: FieldEnv; onChange: (ids: string[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const items = ids.map((id) => env.attachments.find((x) => x.id === id)).filter(Boolean) as Attachment[];
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2">
      {items.map((a) => (
        <div key={a.id} className="relative h-16 w-16">
          <Thumb a={a} className="h-16 w-16" />
          <button
            type="button"
            aria-label={`Remove ${a.name}`}
            onClick={() => {
              env.removeAttachment(a.id);
              onChange(ids.filter((x) => x !== a.id));
            }}
            className="absolute -top-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full bg-ink text-white ring-2 ring-paper"
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      ))}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Photo of this item"
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          if (!files.length) return;
          setBusy(true);
          const added = await env.capture(fieldKey, files);
          onChange([...ids, ...added]);
          setBusy(false);
          e.target.value = "";
        }}
      />
      {ids.length < 4 && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="press inline-flex h-12 items-center gap-2 rounded-[12px] px-3.5 text-[15px] font-semibold text-ink shadow-[inset_0_0_0_1.5px_var(--color-hair-2)]"
        >
          {busy ? <Spinner size={18} /> : <Icon name="camera" size={20} />} {ids.length ? "Another photo" : "Photo"}
        </button>
      )}
    </div>
  );
}

/* ---------- table ---------- */

function TableInput({ field, rows, onChange, env }: { field: TableField; rows: TableRow[]; onChange: (v: unknown) => void; env: FieldEnv }) {
  const issueCol = field.actionsForFailed?.issueColumn;
  // Typing in an auto-filled issue makes it the person's own text (it stops following the checklist note).
  const update = (i: number, colId: string, v: string) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, [colId]: v, ...(colId === issueCol ? { _auto: "" } : {}) } : r)));
  const people = useMemo(() => {
    const assigned = new Set(env.assigned);
    const active = env.employees.filter((e) => e.active);
    return [...active.filter((e) => assigned.has(e.id)), ...active.filter((e) => !assigned.has(e.id))];
  }, [env.employees, env.assigned]);
  const checklistLabel = (key?: string) => {
    if (!key) return null;
    const [fid, iid] = key.split(".");
    const f = env.template.sections.flatMap((s) => s.fields).find((x) => x.id === fid);
    return f?.type === "checklist" ? f.items.find((x) => x.id === iid)?.label ?? null : null;
  };
  return (
    <div>
      {rows.length > 0 && (
        <ol className="divide-y divide-hair border-y border-hair">
          {rows.map((row, i) => {
            const linked = checklistLabel(row._item);
            return (
              <li key={row._id} className="py-3.5">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="label-mono truncate">
                    {linked ? (
                      <>
                        <span className="text-bad">At risk</span> · {linked}
                      </>
                    ) : (
                      `Row ${i + 1}`
                    )}
                  </span>
                  {/* A row raised by an item at risk stays until the item is safe again; it has no delete. */}
                  {!linked && (
                    <button
                      type="button"
                      aria-label={`Remove row ${i + 1}`}
                      onClick={() => onChange(rows.filter((_, j) => j !== i))}
                      className="press -my-1.5 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-bad-wash hover:text-bad"
                    >
                      <Icon name="trash" size={19} />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {field.columns.map((c) => {
                    const toned = c.type === "select" && !!c.options?.length && c.options.every((o) => o.tone);
                    const wideCell = c.type === "textarea" || toned || (field.columns.length % 2 === 1 && c === field.columns[0]);
                    if (toned)
                      return (
                        <div key={c.id} className="col-span-2 min-w-0" role="group" aria-label={c.label}>
                          <span className="mb-1 block text-[13px] font-medium text-ink-3">
                            {c.label}
                            {c.required && <span className="text-accent-ink"> *</span>}
                          </span>
                          <RiskPicker options={c.options!} value={row[c.id] ?? ""} onChange={(v) => update(i, c.id, v)} />
                        </div>
                      );
                    return (
                    <label key={c.id} className={cx("block min-w-0", c.type !== "number" && "col-span-2 sm:col-span-1", wideCell && "sm:col-span-2")}>
                      <span className="mb-1 block text-[13px] font-medium text-ink-3">
                        {c.label}
                        {c.required && <span className="text-accent-ink"> *</span>}
                      </span>
                      {c.type === "textarea" ? (
                        <GrowingTextarea className="field min-h-[52px]" rows={1} value={row[c.id] ?? ""} aria-required={c.required || undefined} onChange={(e) => update(i, c.id, e.target.value)} />
                      ) : c.type === "select" || c.type === "person" ? (
                        <select className="field" value={row[c.id] ?? ""} aria-required={c.required || undefined} onChange={(e) => update(i, c.id, e.target.value)}>
                          <option value="">Choose…</option>
                          {c.type === "select"
                            ? c.options?.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))
                            : people.map((e) => (
                                <option key={e.id} value={e.id}>
                                  {e.firstName} {e.lastName}
                                </option>
                              ))}
                        </select>
                      ) : (
                        <input
                          className="field"
                          type={c.type === "date" ? "date" : "text"}
                          inputMode={c.type === "number" ? "decimal" : undefined}
                          value={row[c.id] ?? ""}
                          aria-required={c.required || undefined}
                          onChange={(e) => update(i, c.id, e.target.value)}
                        />
                      )}
                    </label>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <Button type="button" variant="secondary" icon="plus" className={cx(rows.length > 0 && "mt-3")} onClick={() => onChange([...rows, { _id: rowId() }])}>
        {field.addLabel}
      </Button>
    </div>
  );
}

/** A textarea that grows with what's typed, so a long hazard or control is never cut off mid-word. */
export function GrowingTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [props.value]);
  return <textarea {...props} ref={ref} className={cx(props.className, "resize-none overflow-hidden")} />;
}

const TONE_ON: Record<string, string> = { ok: "bg-ok text-white", warn: "bg-warn text-white", bad: "bg-bad text-white" };
const TONE_DOT: Record<string, string> = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad" };

/** Low / Medium / High as three coloured choices instead of a plain dropdown. */
function RiskPicker({ options, value, onChange }: { options: { value: string; label: string; tone?: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5" role="radiogroup">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(on ? "" : o.value)}
            className={cx(
              "press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[12px] text-[15px] font-semibold transition-colors",
              on ? TONE_ON[o.tone ?? ""] : "bg-surface text-ink-2 shadow-[inset_0_0_0_1px_var(--color-hair-2)]",
            )}
          >
            {!on && <span className={cx("h-2 w-2 rounded-full", TONE_DOT[o.tone ?? ""])} aria-hidden="true" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A read-only coloured badge for a toned option (a step's risk on the record). */
export function ToneBadge({ tone, children }: { tone?: string; children: React.ReactNode }) {
  return (
    <span className={cx("inline-flex h-6 items-center rounded-full px-2.5 text-[12.5px] font-semibold", tone === "bad" ? "bg-bad text-white" : tone === "warn" ? "bg-warn-wash text-[#7a4a05]" : tone === "ok" ? "bg-ok-wash text-ok" : "bg-ink/[0.05] text-ink-3")}>
      {children}
    </span>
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
                  className="press absolute top-0.5 right-0.5 flex h-11 w-11 items-center justify-center rounded-full bg-ink/70 text-white backdrop-blur"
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
      {photo && items.length > 0 && <p className="mt-2 text-[13px] text-ink-4">Compressed on this {deviceWord()} · {fmtBytes(items.reduce((a, b) => a + b.size, 0))} total</p>}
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
