"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { usePdf } from "@/components/form/record";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { Button, Chips, Empty, IconButton, Pill, Segmented, Sheet, Spinner, cx, fmtDate } from "@/components/ui";
import { useApp } from "@/lib/app/store";
import type { CompletionStatus, RecordQuery, Submission } from "@/lib/data/types";
import { eachField, formatValueFull, summarize } from "@/lib/forms/engine";
import { TEMPLATES, findTemplate } from "@/lib/forms/templates";
import { downloadBytes } from "@/lib/pdf/form-pdf";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["S", "M", "T", "W", "T", "F", "S"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

interface Filters {
  projectId: string;
  divisionIds: string[];
  templateIds: string[];
  employeeId: string;
  from: string;
  to: string;
  status: "" | CompletionStatus;
  revised: "" | "original" | "revised";
  text: string;
}
const NO_FILTERS: Filters = { projectId: "", divisionIds: [], templateIds: [], employeeId: "", from: "", to: "", status: "", revised: "", text: "" };

/** One CSV cell, quoted. Text that a spreadsheet would run as a formula (= + - @) is prefixed with an apostrophe. */
function csvCell(v: string) {
  const t = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return `"${safe.replace(/"/g, '""')}"`;
}

export default function RecordsPage() {
  return (
    <Suspense fallback={null}>
      <Records />
    </Suspense>
  );
}

/** Filters live in the URL, so opening a record and coming back keeps the view (and links can be shared). */
function readParams(sp: URLSearchParams, today: Date) {
  const list = (k: string) => (sp.get(k) ? sp.get(k)!.split(",") : []);
  const m = sp.get("month")?.match(/^(\d{4})-(\d{2})$/);
  return {
    month: m ? { y: +m[1], m: +m[2] - 1 } : { y: today.getFullYear(), m: today.getMonth() },
    day: sp.get("day"),
    f: {
      projectId: sp.get("project") ?? "",
      divisionIds: list("division"),
      templateIds: list("form"),
      employeeId: sp.get("by") ?? "",
      from: sp.get("from") ?? "",
      to: sp.get("to") ?? "",
      status: (sp.get("status") ?? "") as Filters["status"],
      revised: (sp.get("revised") ?? "") as Filters["revised"],
      text: sp.get("q") ?? "",
    },
  };
}

function Records() {
  const { adapter, tiles, dir, syncTick, employeeName, topicTitle, toast } = useApp();
  const router = useRouter();
  const sp = useSearchParams();
  const today = new Date();
  const [init] = useState(() => readParams(new URLSearchParams(sp.toString()), today));
  const [month, setMonth] = useState(init.month);
  const [day, setDay] = useState<string | null>(init.day);
  const [f, setF] = useState<Filters>(init.f);
  const [calOpen, setCalOpen] = useState(false);
  const [rows, setRows] = useState<Submission[] | null>(null);
  const [sheet, setSheet] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [zip, setZip] = useState<{ done: number; total: number } | null>(null);
  const [text, setText] = useState(init.f.text);

  useEffect(() => {
    const q = new URLSearchParams();
    q.set("month", `${month.y}-${pad(month.m + 1)}`);
    if (day) q.set("day", day);
    if (f.projectId) q.set("project", f.projectId);
    if (f.divisionIds.length) q.set("division", f.divisionIds.join(","));
    if (f.templateIds.length) q.set("form", f.templateIds.join(","));
    if (f.employeeId) q.set("by", f.employeeId);
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
    if (f.status) q.set("status", f.status);
    if (f.revised) q.set("revised", f.revised);
    if (f.text) q.set("q", f.text);
    const next = `?${q.toString()}`;
    if (next !== window.location.search) window.history.replaceState(null, "", `${window.location.pathname}${next}`);
  }, [month, day, f]);
  const { build, download } = usePdf();
  const lookups = useMemo(() => ({ employeeName, topicTitle }), [employeeName, topicTitle]);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => setF((x) => ({ ...x, text })), 220);
    return () => clearTimeout(t);
  }, [text]);

  // Everything except the calendar's month/day goes to the backend query (RLS applies there).
  useEffect(() => {
    if (!adapter) return;
    const q: RecordQuery = {
      projectIds: f.projectId ? [f.projectId] : undefined,
      divisionIds: f.divisionIds.length ? f.divisionIds : undefined,
      templateIds: f.templateIds.length ? f.templateIds : undefined,
      employeeIds: f.employeeId ? [f.employeeId] : undefined,
      from: f.from || undefined,
      to: f.to || undefined,
      status: f.status ? [f.status] : undefined,
      revised: f.revised || undefined,
      text: f.text || undefined,
    };
    setRows(null);
    adapter.listSubmissions(q).then(setRows).catch(() => setRows([]));
  }, [adapter, f, syncTick]);

  const byDay = useMemo(() => {
    const m = new Map<string, Submission[]>();
    for (const r of rows ?? []) m.set(r.formDate, [...(m.get(r.formDate) ?? []), r]);
    return m;
  }, [rows]);

  const ranged = !!(f.from || f.to);
  const monthKey = `${month.y}-${pad(month.m + 1)}`;
  const list = useMemo(() => {
    if (!rows) return null;
    if (day) return rows.filter((r) => r.formDate === day);
    if (ranged) return rows;
    return rows.filter((r) => r.formDate.startsWith(monthKey));
  }, [rows, day, ranged, monthKey]);

  // Selection only ever covers what's on screen, so the ZIP count matches the archive.
  useEffect(() => {
    if (!list) return;
    const shown = new Set(list.map((r) => r.id));
    setSelected((sel) => (sel.size && [...sel].some((id) => !shown.has(id)) ? new Set([...sel].filter((id) => shown.has(id))) : sel));
  }, [list]);

  const allChecked = !!list?.length && list.every((r) => selected.has(r.id));
  const activeCount = f.divisionIds.length + f.templateIds.length + (f.employeeId ? 1 : 0) + (f.from || f.to ? 1 : 0) + (f.status ? 1 : 0) + (f.revised ? 1 : 0);

  if (!tiles.includes("records") || !dir)
    return (
      <Screen title="Records">
        <Empty icon="locked" title="Records aren’t on your account">
          Ask an administrator to give you access to Records.
        </Empty>
      </Screen>
    );

  const projects = [...dir.projects].sort((a, b) => b.number.localeCompare(a.number));

  async function downloadZip() {
    const ids = [...selected];
    const subs = (rows ?? []).filter((r) => ids.includes(r.id));
    if (!subs.length) return;
    const { default: JSZip } = await import("jszip");
    const z = new JSZip();
    setZip({ done: 0, total: subs.length });
    const csv = [["record_id", "form", "project_number", "project", "form_date", "submitted_by", "submitted_at", "status", "version", "file"].join(",")];
    const esc = csvCell;
    try {
      for (const [i, s] of subs.entries()) {
        const { bytes, name } = await build(s);
        z.file(`${s.context.project.number}/${name}`, bytes);
        const t = findTemplate(s.templateId);
        csv.push([s.id, t?.name ?? s.templateId, s.context.project.number, s.context.project.name, s.formDate, s.submittedByName, s.submittedAt, s.status, String(s.version), `${s.context.project.number}/${name}`].map(esc).join(","));
        setZip({ done: i + 1, total: subs.length });
      }
      z.file("index.csv", csv.join("\n"));
      const blob = await z.generateAsync({ type: "blob", compression: "DEFLATE" });
      downloadBytes(blob, `halvard-records-${ymd(new Date())}.zip`, "application/zip");
      toast(`${subs.length} records downloaded`, "ok");
    } catch {
      toast("Couldn’t build the ZIP", "bad");
    } finally {
      setZip(null);
    }
  }

  function csvDownload(rowsOut: string[][], name: string) {
    downloadBytes(new Blob([rowsOut.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }), name, "text/csv");
  }

  /** Every record with its full summary. Filtered to one form type, every field gets its own column, untruncated. */
  function exportCsv(rows: Submission[]) {
    const head = ["record_id", "form", "project_number", "project", "division", "form_date", "submitted_by", "submitted_at_utc", "submitted_at_local", "status", "version", "revised_by", "revised_at", "summary"];
    const kinds = new Set(rows.map((r) => r.templateId));
    const one = kinds.size === 1 ? findTemplate([...kinds][0]) : undefined;
    const fields = one ? eachField(one).map((x) => x.field).filter((f) => f.type !== "info" && f.type !== "photos" && f.type !== "files") : [];
    const local = (iso: string) => new Date(iso).toLocaleString("en-US", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
    csvDownload(
      [
        [...head, ...fields.map((f) => f.label)],
        ...rows.map((s) => {
          const t = findTemplate(s.templateId);
          return [
            s.id, t?.name ?? s.templateId, s.context.project.number, s.context.project.name, dir?.divisions.find((d) => d.id === s.divisionId)?.name ?? "", s.formDate, s.submittedByName, s.submittedAt, local(s.submittedAt), s.status, String(s.version), s.revisedByName ?? "", s.revisedAt ?? "",
            t ? summarize(t, s.values, lookups, { full: true }) : "",
            ...fields.map((f) => (t ? formatValueFull(t, f, s.values[f.id], s.values, lookups) : "")),
          ];
        }),
      ],
      `halvard-records-${one ? `${one.id}-` : ""}${ymd(new Date())}.csv`,
    );
  }

  /** Payroll: one row per person per project per day, with the hours reported. Anyone on two jobs that day is flagged. */
  function exportHours(rows: Submission[]) {
    const out = [["date", "project_number", "project", "employee_number", "employee", "hours", "record_id", "check"]];
    const seen = new Set<string>();
    const reports = rows.filter((r) => r.templateId === "daily-report").sort((a, b) => a.formDate.localeCompare(b.formDate) || a.submittedAt.localeCompare(b.submittedAt));
    const jobsPerDay = new Map<string, Set<string>>();
    for (const s of reports) for (const id of (s.values.crew as string[]) ?? []) {
      const k = `${s.formDate}|${id}`;
      jobsPerDay.set(k, (jobsPerDay.get(k) ?? new Set()).add(s.projectId));
    }
    for (const s of reports) {
      const hours = typeof s.values.crew_hours === "number" ? String(s.values.crew_hours) : "";
      for (const id of (s.values.crew as string[]) ?? []) {
        const key = `${s.formDate}|${s.projectId}|${id}`;
        if (seen.has(key)) continue; // a second report for the same job and day never doubles the hours
        seen.add(key);
        const e = dir?.employees.find((x) => x.id === id);
        const jobs = jobsPerDay.get(`${s.formDate}|${id}`)?.size ?? 1;
        out.push([s.formDate, s.context.project.number, s.context.project.name, e?.employeeNumber ?? "", employeeName(id), hours, s.id, jobs > 1 ? `on ${jobs} jobs this day` : ""]);
      }
    }
    csvDownload(out, `halvard-crew-hours-${ymd(new Date())}.csv`);
  }

  const shiftMonth = (n: number) => {
    setDay(null);
    setMonth(({ y, m }) => {
      const d = new Date(y, m + n, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  };

  const years = Array.from({ length: 5 }, (_, i) => today.getFullYear() - 3 + i);

  return (
    <Screen title="Records" wide>
      <div className="flex flex-col gap-4 pt-2 pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[30px] leading-[1.08] font-semibold tracking-[-0.025em] lg:text-[32px]">Records</h1>
          <p className="mt-1.5 text-[15px] text-ink-3">Every submitted form you can see, including closed projects.</p>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Icon name="search" size={20} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-4" />
          <input className="field pl-11" placeholder="Search project, person or anything written" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search records" type="search" />
        </div>
        <div className="flex gap-2">
          <select className="field min-w-0 flex-1 sm:w-[300px] sm:flex-none" value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })} aria-label="Project" data-testid="records-project">
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.number} · {p.name}
                {p.status === "closed" ? " (closed)" : ""}
              </option>
            ))}
          </select>
          <Button size="md" icon="filter" onClick={() => setSheet(true)} className="h-[52px] lg:h-[46px]" data-testid="records-filters">
            Filters{activeCount ? ` · ${activeCount}` : ""}
          </Button>
        </div>
      </div>

      {activeCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {f.divisionIds.map((id) => (
            <FilterPill key={id} onClear={() => setF({ ...f, divisionIds: f.divisionIds.filter((x) => x !== id) })}>
              {dir.divisions.find((d) => d.id === id)?.name}
            </FilterPill>
          ))}
          {f.templateIds.map((id) => (
            <FilterPill key={id} onClear={() => setF({ ...f, templateIds: f.templateIds.filter((x) => x !== id) })}>
              {findTemplate(id)?.name}
            </FilterPill>
          ))}
          {f.employeeId && <FilterPill onClear={() => setF({ ...f, employeeId: "" })}>{employeeName(f.employeeId)}</FilterPill>}
          {(f.from || f.to) && (
            <FilterPill onClear={() => setF({ ...f, from: "", to: "" })}>
              {f.from ? fmtDate(f.from) : "…"} – {f.to ? fmtDate(f.to) : "…"}
            </FilterPill>
          )}
          {f.status && <FilterPill onClear={() => setF({ ...f, status: "" })}>{f.status === "complete" ? "Complete" : "Needs signatures"}</FilterPill>}
          {f.revised && <FilterPill onClear={() => setF({ ...f, revised: "" })}>{f.revised === "revised" ? "Revised" : "Never revised"}</FilterPill>}
          <button className="h-9 px-2 text-[14px] font-semibold text-ink-3 hover:text-ink" onClick={() => setF({ ...NO_FILTERS, projectId: f.projectId, text: f.text })}>
            Clear all
          </button>
        </div>
      )}

      {/* The calendar sits beside the list only on very wide screens; below that it folds above the list so the
          table gets the full width. */}
      <div className="mt-8 2xl:grid 2xl:grid-cols-[320px_minmax(0,1fr)] 2xl:gap-12">
        {/* Calendar */}
        <section aria-label="Calendar" className={cx("lg:flex lg:flex-wrap lg:items-center lg:gap-x-3 2xl:block", ranged && "hidden 2xl:block 2xl:opacity-40")}>
          <div className="flex items-center justify-between gap-2 lg:justify-start 2xl:justify-between">
            <div className="flex items-center gap-1">
              <select className="field field-sm min-h-11 w-auto font-semibold" value={month.m} onChange={(e) => (setDay(null), setMonth({ ...month, m: +e.target.value }))} aria-label="Month">
                {MONTHS.map((m, i) => (
                  <option key={m} value={i}>
                    {m}
                  </option>
                ))}
              </select>
              <select className="field field-sm min-h-11 w-auto" value={month.y} onChange={(e) => (setDay(null), setMonth({ ...month, y: +e.target.value }))} aria-label="Year">
                {years.map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
            </div>
            <div className="flex">
              <IconButton icon="chev-l" label="Previous month" onClick={() => shiftMonth(-1)} />
              <IconButton icon="chev-r" label="Next month" onClick={() => shiftMonth(1)} />
            </div>
          </div>
          <div className={cx("lg:order-last lg:w-[420px] 2xl:w-auto", !calOpen && "hidden 2xl:block")}>
            <MonthGrid y={month.y} m={month.m} byDay={byDay} day={day} onDay={(d) => setDay(d === day ? null : d)} today={ymd(today)} />
          </div>
          <button onClick={() => setCalOpen((o) => !o)} className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] text-[14.5px] font-semibold text-ink-2 hover:bg-ink/[0.04] lg:mt-0 lg:w-auto lg:justify-start lg:px-3 2xl:hidden" aria-expanded={calOpen}>
            <Icon name="calendar" size={18} /> {calOpen ? "Hide calendar" : day ? `${fmtDate(day)} · show calendar` : "Pick a day"}
          </button>
          {ranged && <p className="mt-3 text-[13.5px] text-ink-3">A date range is set, so the list shows the range instead of the calendar month.</p>}
        </section>

        {/* List */}
        <section className="mt-6 min-w-0 2xl:mt-0" aria-labelledby="list-h">
          <div className="flex min-h-12 items-center justify-between gap-3 border-b border-hair pb-2">
            <div className="flex items-center gap-3">
              <RowCheck on={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(list?.map((r) => r.id)))} label="Select all shown" />
              <h2 id="list-h" className="text-[16px] font-semibold">
                {day ? fmtDate(day, { weekday: "long", month: "long", day: "numeric" }) : ranged ? "Date range" : `${MONTHS[month.m]} ${month.y}`}
                <span className="tnum ml-2 font-normal text-ink-3">{list ? list.length : ""}</span>
              </h2>
            </div>
            <div className="flex items-center gap-1">
              {selected.size === 0 && list && list.length > 0 && (
                <Button size="sm" variant="ghost" icon="download" onClick={() => exportCsv(list)} className="h-11" data-testid="export-csv">
                  CSV
                </Button>
              )}
              {selected.size === 0 && list && list.some((r) => r.templateId === "daily-report") && (
                <Button size="sm" variant="ghost" icon="people" onClick={() => exportHours(list)} className="hidden h-11 sm:inline-flex" data-testid="export-hours">
                  Crew hours
                </Button>
              )}
            </div>
            {selected.size > 0 && (
              <div className="fixed inset-x-0 bottom-[calc(var(--nav-h)+var(--safe-bottom))] z-20 flex items-center justify-between gap-2 bg-ink px-5 py-3 text-white lg:static lg:bg-transparent lg:p-0 lg:text-ink">
                <span className="tnum text-[15px] font-semibold lg:hidden">{selected.size} selected</span>
                <span className="flex items-center gap-1">
                  <button className="h-11 px-3 text-[14.5px] font-semibold opacity-80 hover:opacity-100 lg:text-ink-3" onClick={() => setSelected(new Set())}>
                    Clear
                  </button>
                  <Button size="sm" variant="accent" icon="archive" onClick={downloadZip} loading={!!zip} data-testid="download-zip" className="h-11">
                    {zip ? `${zip.done}/${zip.total}` : `ZIP · ${selected.size}`}
                  </Button>
                </span>
              </div>
            )}
          </div>

          {list === null ? (
            <div className="flex justify-center py-16 text-ink-4">
              <Spinner />
            </div>
          ) : list.length === 0 ? (
            <Empty icon="calendar" title="No records here">
              {day ? "Nothing was filed on this day with these filters." : "Try another month, project or filter."}
            </Empty>
          ) : (
            <>
              {/* Desktop table */}
              <table className="hidden w-full table-fixed text-left text-[14.5px] lg:table" data-testid="records-table">
                <colgroup>
                  <col className="w-11" />
                  <col className="w-[68px]" />
                  <col />
                  <col className="w-[30%]" />
                  <col className="w-[190px]" />
                  <col className="w-12" />
                </colgroup>
                <thead>
                  <tr className="label-mono h-10 [&>th]:font-medium">
                    <th />
                    <th>Date</th>
                    <th>Form</th>
                    <th>Project · by</th>
                    <th>Status</th>
                    <th className="sr-only">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hair border-y border-hair">
                  {list.map((r) => {
                    const t = findTemplate(r.templateId);
                    const on = selected.has(r.id);
                    return (
                      <tr key={r.id} className={cx("group h-[64px] cursor-pointer hover:bg-surface [&>td]:py-2", on && "bg-surface")} onClick={() => router.push(`/forms/view/?id=${r.id}`)}>
                        <td onClick={(e) => e.stopPropagation()}>
                          <RowCheck on={on} onChange={() => toggle(r.id)} label={`Select ${t?.name} ${r.formDate}`} />
                        </td>
                        <td className="tnum whitespace-nowrap text-ink-2">{fmtDate(r.formDate)}</td>
                        <td className="pr-5">
                          <Link href={`/forms/view/?id=${r.id}`} className="block truncate font-semibold" onClick={(e) => e.stopPropagation()}>
                            {t?.name}
                          </Link>
                          <span className="line-clamp-2 text-[13px] leading-snug text-ink-3">{t ? summarize(t, r.values, lookups) : ""}</span>
                        </td>
                        <td className="pr-4">
                          <span className="block truncate">
                            <span className="font-mono text-[13px] text-ink-3">{r.context.project.number}</span> {r.context.project.name}
                          </span>
                          <span className="block truncate text-[13px] text-ink-3">{r.submittedByName}</span>
                        </td>
                        <td>
                          <span className="flex items-center gap-1.5">
                            {r.status === "complete" ? <Pill tone="ok">Complete</Pill> : <Pill tone="warn">Needs signatures</Pill>}
                            {r.version > 1 && <Pill>v{r.version}</Pill>}
                          </span>
                        </td>
                        <td className="text-right" onClick={(e) => e.stopPropagation()}>
                          <IconButton icon="download" label={`Download PDF of ${t?.name} ${r.formDate}`} onClick={() => download(r)} size={40} className="text-ink-3 hover:text-ink" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Phone list */}
              <ul className="divide-y divide-hair border-b border-hair lg:hidden">
                {list.map((r) => {
                  const t = findTemplate(r.templateId);
                  const on = selected.has(r.id);
                  return (
                    <li key={r.id} className="flex items-center gap-3">
                      <RowCheck on={on} onChange={() => toggle(r.id)} label={`Select ${t?.name} ${r.formDate}`} />
                      <Link href={`/forms/view/?id=${r.id}`} className="flex min-h-[72px] min-w-0 flex-1 items-center gap-3 py-3" data-testid="record-row">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[16px] font-semibold">{t?.name}</span>
                            {r.status === "needs_signatures" && (
                              <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-warn">
                                <span className="h-2 w-2 rounded-full bg-warn" aria-hidden="true" />
                                Signatures
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[13.5px] text-ink-3">
                            <span className="tnum">{fmtDate(r.formDate)}</span> · <span className="font-mono text-[12.5px]">{r.context.project.number}</span> · {r.submittedByName}
                          </div>
                        </div>
                        {r.version > 1 && <Pill>v{r.version}</Pill>}
                        <Icon name="chev-r" size={20} className="shrink-0 text-ink-4" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      </div>

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title="Filter records"
        wide
        footer={
          <div className="flex gap-2">
            <Button block size="lg" onClick={() => setF({ ...NO_FILTERS, projectId: f.projectId, text: f.text })}>
              Reset
            </Button>
            <Button block size="lg" variant="primary" onClick={() => setSheet(false)}>
              Show {rows?.length ?? ""} records
            </Button>
          </div>
        }
      >
        <div className="space-y-7">
          <FilterGroup label="Division">
            <Chips label="Division" value={f.divisionIds} onChange={(v) => setF({ ...f, divisionIds: v })} options={dir.divisions.map((d) => ({ value: d.id, label: d.name }))} />
          </FilterGroup>
          <FilterGroup label="Form type">
            <Chips label="Form type" value={f.templateIds} onChange={(v) => setF({ ...f, templateIds: v })} options={TEMPLATES.map((t) => ({ value: t.id, label: t.name }))} />
          </FilterGroup>
          <FilterGroup label="Submitted by">
            <select className="field" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })} aria-label="Submitted by">
              <option value="">Anyone</option>
              {dir.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.lastName}, {e.firstName} · #{e.employeeNumber}
                </option>
              ))}
            </select>
          </FilterGroup>
          <FilterGroup label="Date range">
            <div className="grid grid-cols-2 gap-2">
              <input type="date" className="field tnum" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="From" />
              <input type="date" className="field tnum" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="To" />
            </div>
          </FilterGroup>
          <FilterGroup label="Completion">
            <Segmented
              name="Completion"
              size="md"
              value={f.status || "any"}
              onChange={(v) => setF({ ...f, status: v === "any" ? "" : (v as CompletionStatus) })}
              options={[
                { value: "any", label: "Any" },
                { value: "complete", label: "Complete" },
                { value: "needs_signatures", label: "Needs signatures" },
              ]}
            />
          </FilterGroup>
          <FilterGroup label="Revisions">
            <Segmented
              name="Revisions"
              size="md"
              value={f.revised || "any"}
              onChange={(v) => setF({ ...f, revised: v === "any" ? "" : (v as Filters["revised"]) })}
              options={[
                { value: "any", label: "Any" },
                { value: "original", label: "Never revised" },
                { value: "revised", label: "Revised" },
              ]}
            />
          </FilterGroup>
        </div>
      </Sheet>
    </Screen>
  );

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
}

function MonthGrid({ y, m, byDay, day, onDay, today }: { y: number; m: number; byDay: Map<string, Submission[]>; day: string | null; onDay: (d: string) => void; today: string }) {
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => `${y}-${pad(m + 1)}-${pad(i + 1)}`)];
  const max = Math.max(1, ...cells.map((c) => (c ? (byDay.get(c)?.length ?? 0) : 0)));
  const monthTotal = cells.reduce((a, c) => a + (c ? (byDay.get(c)?.length ?? 0) : 0), 0);
  const needs = cells.reduce((a, c) => a + (c ? (byDay.get(c)?.filter((s) => s.status === "needs_signatures").length ?? 0) : 0), 0);
  return (
    <div className="mt-3" data-testid="calendar">
      <div className="grid grid-cols-7 text-center">
        {DOW.map((d, i) => (
          <div key={i} className="label-mono py-2 text-[10.5px]">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((c, i) => {
          if (!c) return <div key={i} />;
          const list = byDay.get(c) ?? [];
          const n = list.length;
          const on = day === c;
          const warn = list.some((s) => s.status === "needs_signatures");
          return (
            <button
              key={c}
              onClick={() => onDay(c)}
              aria-pressed={on}
              aria-label={`${fmtDate(c, { month: "long", day: "numeric" })}: ${n} record${n === 1 ? "" : "s"}`}
              className={cx(
                "press relative flex aspect-square flex-col items-center justify-center rounded-[10px] text-[14px]",
                on ? "bg-ink text-white" : n ? "hover:bg-ink/[0.05]" : "text-ink-4",
                c === today && !on && "shadow-[inset_0_0_0_1.5px_var(--color-ink)]",
              )}
            >
              <span className={cx("tnum leading-none", n > 0 && !on && "font-semibold text-ink")}>{Number(c.slice(-2))}</span>
              {n > 0 && (
                <span className={cx("tnum mt-1 flex items-center gap-1 text-[11px] leading-none font-semibold", on ? "text-white" : "text-ink-3")}>
                  <span className={cx("h-1.5 w-1.5 rounded-full", on ? "bg-white" : warn ? "bg-warn" : "bg-accent")} style={{ opacity: on ? 1 : 0.5 + (n / max) * 0.5 }} />
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex items-center gap-4 border-t border-hair pt-3 text-[13.5px] text-ink-3">
        <span>
          <b className="tnum font-semibold text-ink">{monthTotal}</b> records
        </span>
        {needs > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-3 rounded-full bg-warn" /> <b className="tnum font-semibold text-ink">{needs}</b> need signatures
          </span>
        )}
      </div>
    </div>
  );
}

function RowCheck({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <button role="checkbox" aria-checked={on} aria-label={label} onClick={onChange} className="flex h-12 w-10 shrink-0 items-center justify-center">
      <span className={cx("flex h-[24px] w-[24px] items-center justify-center rounded-[7px] transition-colors", on ? "bg-ink text-white" : "bg-surface shadow-[inset_0_0_0_1.5px_var(--color-hair-2)]")}>
        {on && <Icon name="check" size={16} strokeWidth={2.5} />}
      </span>
    </button>
  );
}

function FilterPill({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
  return (
    <button onClick={onClear} className="press inline-flex h-11 items-center gap-1.5 rounded-full bg-ink/[0.06] pr-3 pl-3.5 text-[14px] font-medium hover:bg-ink/[0.09]">
      {children}
      <Icon name="close" size={15} className="text-ink-3" />
      <span className="sr-only">(remove filter)</span>
    </button>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="label-mono mb-2.5">{label}</div>
      {children}
    </div>
  );
}
