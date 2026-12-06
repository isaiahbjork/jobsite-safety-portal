"use client";

// Read-only rendering of a submitted record, driven by the same template as the form.

import { useCallback } from "react";
import { useApp } from "@/lib/app/store";
import { COMPANY } from "@/lib/data/seed-directory";
import type { Attachment, FormValues, Submission, SubmissionVersion } from "@/lib/data/types";
import { actionsTable, cellText, checklistLabels, computeValue, formatValue, isEmpty, isVisible, toolboxNotOnFile, type Lookups } from "@/lib/forms/engine";
import type { ChecklistAnswer, Field, FormTemplate, TableRow } from "@/lib/forms/schema";
import { buildFormPdf, downloadBytes, pdfFileName } from "@/lib/pdf/form-pdf";
import { findTemplate } from "@/lib/forms/templates";
import { Icon } from "../icons";
import { cx, fmtBytes } from "../ui";
import { Thumb, ToneBadge } from "./fields";
import { getMediaBlob } from "./media";

export function RecordBody({
  template,
  values,
  attachments,
  lookups,
  highlight,
  renderField,
}: {
  template: FormTemplate;
  values: FormValues;
  attachments: Attachment[];
  lookups: Lookups;
  highlight?: Set<string>;
  /** Render a field some other way (a live list instead of the stored table); undefined keeps the default. */
  renderField?: (f: Field) => React.ReactNode | undefined;
}) {
  return (
    <div className="space-y-10">
      {template.sections.map((section) => {
        const fields = section.fields.filter((f) => isVisible(f, values) && f.type !== "info");
        if (!fields.length) return null;
        return (
          <section key={section.id} aria-labelledby={`r-${section.id}`}>
            <h2 id={`r-${section.id}`} className="label-mono pb-2">
              {section.title}
            </h2>
            <dl className="divide-y divide-hair border-y border-hair">
              {fields.map((f) => {
                const custom = renderField?.(f);
                if (custom !== undefined) return <div key={f.id}>{custom}</div>;
                const v = values[f.id];
                const changed = highlight?.has(f.id);
                if (f.type === "checklist") {
                  const answers = (v as Record<string, ChecklistAnswer>) ?? {};
                  const labels = checklistLabels(f);
                  return (
                    <div key={f.id} className="py-3">
                      {/* A checklist named like its section doesn't show its name twice. */}
                      <dt className={f.label.toLowerCase() === section.title.toLowerCase() ? "sr-only" : "pb-1 text-[14px] font-medium text-ink-3"}>{f.label}</dt>
                      <dd>
                        <ul className="space-y-1.5">
                          {f.items.map((item) => {
                            const a = answers[item.id];
                            return (
                              <li key={item.id} className={cx("flex gap-3 text-[15px] leading-snug", highlight?.has(`${f.id}.${item.id}`) && "-mx-2 rounded-[6px] bg-accent-wash px-2 shadow-[inset_2px_0_0_var(--color-accent)]")}>
                                <span
                                  className={cx(
                                    "mt-[1px] inline-flex h-[22px] w-[72px] shrink-0 items-center justify-center rounded-full text-[12px] font-semibold",
                                    a?.r === "pass" ? "bg-ok-wash text-ok" : a?.r === "fail" ? "bg-bad text-white" : "bg-ink/[0.05] text-ink-3",
                                  )}
                                >
                                  {a?.r ? labels[a.r] : "—"}
                                </span>
                                <span className="min-w-0">
                                  {item.label}
                                  {a?.note && <span className="mt-0.5 block text-[14px] text-ink-3">“{a.note}”</span>}
                                  {!!a?.photos?.length && (
                                    <span className="mt-1.5 flex gap-1.5">
                                      {a.photos.map((pid) => {
                                        const att = attachments.find((x) => x.id === pid);
                                        return att ? <Thumb key={pid} a={att} className="h-16 w-16" /> : null;
                                      })}
                                    </span>
                                  )}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </dd>
                    </div>
                  );
                }
                if (f.type === "table") {
                  const rows = (v as TableRow[]) ?? [];
                  const cellNode = (c: (typeof f.columns)[number], r: TableRow) => {
                    const raw = String(r[c.id] ?? "");
                    const opt = c.type === "select" ? c.options?.find((o) => o.value === raw) : undefined;
                    if (opt?.tone) return <ToneBadge tone={opt.tone}>{opt.label}</ToneBadge>;
                    return (
                      <>
                        {cellText(c, raw, lookups) || "—"}
                        {raw && c.unit ? ` ${c.unit}` : ""}
                      </>
                    );
                  };
                  return (
                    <div key={f.id} className={cx("py-3", changed && "-mx-2 rounded-[8px] bg-accent-wash px-2 shadow-[inset_2px_0_0_var(--color-accent)]")}>
                      <dt className="pb-1.5 text-[14px] font-medium text-ink-3">{f.label}</dt>
                      {/* Phones: each row as a stacked group, so nothing is cut off or hidden off to the side. */}
                      <dd className="sm:hidden">
                        {rows.length ? (
                          <ol className="divide-y divide-hair">
                            {rows.map((r, i) => (
                              <li key={r._id} className="py-2.5 first:pt-0.5">
                                <div className="label-mono pb-1 text-[11px]">
                                  {f.columns[0]?.label ?? "Row"} {i + 1}
                                </div>
                                <dl className="space-y-1.5">
                                  {f.columns.map((c) => (
                                    <div key={c.id} className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 text-[14.5px] leading-snug">
                                      <dt className="text-ink-3">{c.label}</dt>
                                      <dd className="min-w-0 break-words whitespace-pre-wrap text-ink">{cellNode(c, r)}</dd>
                                    </div>
                                  ))}
                                </dl>
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <span className="text-[15px] text-ink-3">None</span>
                        )}
                      </dd>
                      <dd className="-mx-1 hidden overflow-x-auto sm:block">
                        {rows.length ? (
                          <table className="w-full text-left text-[14px]">
                            <thead>
                              <tr className="text-ink-3">
                                {f.columns.map((c) => (
                                  <th key={c.id} className="px-1 pb-1 font-medium">
                                    {c.label}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-hair">
                              {rows.map((r) => (
                                <tr key={r._id}>
                                  {f.columns.map((c) => (
                                    <td key={c.id} className="px-1 py-1.5 align-top whitespace-pre-wrap">
                                      {cellNode(c, r)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <span className="px-1 text-[15px] text-ink-3">None</span>
                        )}
                      </dd>
                    </div>
                  );
                }
                if (f.type === "photos" || f.type === "files") {
                  const ids = (v as string[]) ?? [];
                  const items = ids.map((id) => attachments.find((a) => a.id === id)).filter(Boolean) as Attachment[];
                  return (
                    <div key={f.id} className="py-3">
                      <dt className="pb-2 text-[14px] font-medium text-ink-3">{f.label}</dt>
                      <dd>
                        {items.length === 0 ? (
                          <span className="text-[15px] text-ink-3">—</span>
                        ) : f.type === "photos" ? (
                          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {items.map((a) => (
                              <li key={a.id}>
                                <Thumb a={a} />
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <ul className="space-y-1">
                            {items.map((a) => (
                              <li key={a.id}>
                                <MediaLink a={a} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </dd>
                    </div>
                  );
                }
                const text = f.type === "computed" ? formatValue(template, f, null, values, lookups) : formatValue(template, f, v, values, lookups);
                const warn = f.type === "computed" && f.warnAbove !== undefined && (computeValue(template, f, values) ?? 0) > f.warnAbove;
                return (
                  <div key={f.id} className={cx("grid gap-1 py-3 sm:grid-cols-[minmax(0,220px)_1fr] sm:gap-6", changed && "-mx-2 rounded-[8px] bg-accent-wash px-2 shadow-[inset_2px_0_0_var(--color-accent)]")}>
                    <dt className="text-[14px] font-medium text-ink-3 sm:pt-px">{f.label}</dt>
                    <dd className={cx("text-[15.5px] leading-snug whitespace-pre-wrap", isEmpty(f, v) && f.type !== "computed" ? "text-ink-4" : "text-ink", warn && "font-semibold text-bad", toolboxNotOnFile(f, values) && "font-semibold text-warn")}>
                      {text}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

function MediaLink({ a }: { a: Attachment }) {
  const { adapter } = useApp();
  return (
    <button
      type="button"
      onClick={async () => {
        const b = await getMediaBlob(adapter, a.id);
        if (b) window.open(URL.createObjectURL(b), "_blank");
      }}
      className="inline-flex min-h-[44px] items-center gap-2 text-[15px] font-medium underline decoration-hair-2 underline-offset-4 hover:decoration-ink"
    >
      <Icon name={a.mimeType === "application/pdf" ? "pdf" : "file"} size={19} className="text-ink-3" />
      {a.name} <span className="text-ink-3 no-underline">{fmtBytes(a.size)}</span>
    </button>
  );
}

/** Builds the PDF for a record (or one of its prior versions) with this user's lookups and media. */
export function usePdf() {
  const { adapter, employeeName, topicTitle } = useApp();
  const build = useCallback(
    async (s: Submission, v?: SubmissionVersion) => {
      const template = findTemplate(s.templateId)!;
      const prior = !!v && v.version !== s.version;
      const history = adapter ? await adapter.listVersions(s.id).catch(() => []) : [];
      // Corrective actions print as they stand now, so a closed one never reads "Open" on the PDF.
      const actions = adapter && !prior && actionsTable(template) ? await adapter.listActions({ submissionIds: [s.id] }).catch(() => undefined) : undefined;
      const bytes = await buildFormPdf(s, template, {
        history,
        actions,
        company: COMPANY.name,
        lookups: { employeeName, topicTitle },
        getMedia: (id) => getMediaBlob(adapter, id),
        version: v && v.version !== s.version ? v : undefined,
      });
      return { bytes, name: pdfFileName(s, template, v && v.version !== s.version ? v.version : undefined) };
    },
    [adapter, employeeName, topicTitle],
  );
  const download = useCallback(
    async (s: Submission, v?: SubmissionVersion) => {
      const { bytes, name } = await build(s, v);
      downloadBytes(bytes, name);
    },
    [build],
  );
  return { build, download };
}
