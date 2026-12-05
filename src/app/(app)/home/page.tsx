"use client";

// Home is what needs doing, not a second menu. Field roles see today's job: the daily report,
// this week's toolbox talk, signatures owed and quick starts. Office roles see the company:
// jobs with no report yet, recent incidents and records waiting on signatures.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ProjectPicker } from "@/components/project-picker";
import { Screen } from "@/components/shell";
import { Icon } from "@/components/icons";
import { SyncBadge, itemState } from "@/components/sync";
import { Button, Pill, cx, fmtDate, fmtTime, relTime } from "@/components/ui";
import { WeatherInline } from "@/components/weather";
import { ROLE_LABEL, hasRole, primaryRole } from "@/lib/access";
import { beginForm } from "@/lib/app/drafts";
import { useApp } from "@/lib/app/store";
import { getWeather } from "@/lib/conditions";
import { drafts as draftStore } from "@/lib/device/db";
import { progress, slotsNeedingSignature, summarize } from "@/lib/forms/engine";
import { TEMPLATES, findTemplate } from "@/lib/forms/templates";
import type { Draft, Employee, Submission, Tile, WeatherReading } from "@/lib/data/types";
import type { TableRow } from "@/lib/forms/schema";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return ymd(d);
};

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening";
}

const canStart = (me: Employee, id: string) => {
  const t = findTemplate(id);
  return !!t && (!t.roles || t.roles.some((r) => me.roles.includes(r)));
};

type Project = ReturnType<typeof useApp>["project"];

export default function HomePage() {
  const { me, project, setProjectId, tiles, dir, adapter, sync, syncTick, employeeName, topicTitle } = useApp();
  const router = useRouter();
  const [pickOpen, setPickOpen] = useState(false);
  const [weather, setWeather] = useState<WeatherReading | null>(null);
  const [myDrafts, setDrafts] = useState<Draft[]>([]);
  const [recent, setRecent] = useState<Submission[] | null>(null);
  const [today, setToday] = useState<Submission[] | null>(null);
  const [week, setWeek] = useState<Submission[]>([]);
  const [inspections, setInspections] = useState<Submission[]>([]);
  const [starting, setStarting] = useState<string | null>(null);

  const field = !!me && hasRole(me, "employee", "foreman", "superintendent") && tiles.includes("forms");
  const office = !!me && tiles.includes("records") && !field;

  useEffect(() => {
    if (!project) return;
    setWeather(null);
    getWeather(project).then(setWeather);
  }, [project]);

  useEffect(() => {
    if (me) draftStore.list(me.id).then((d) => setDrafts(d.filter((x) => x.state === "editing")));
  }, [syncTick, me]);

  useEffect(() => {
    if (!adapter || !me) return;
    adapter.listSubmissions({ employeeIds: [me.id] }).then((r) => setRecent(r.slice(0, 5)));
    // Today and the last 7 days across everything this person can see (the backend scopes it).
    adapter.listSubmissions({ from: daysAgo(7), to: ymd(new Date()) }).then((r) => {
      setWeek(r);
      setToday(r.filter((s) => s.formDate === ymd(new Date())));
    });
    // Corrective actions still open from the last month of inspections.
    adapter.listSubmissions({ templateIds: ["site-inspection"], from: daysAgo(30) }).then(setInspections);
  }, [adapter, me, syncTick]);

  const lookups = useMemo(() => ({ employeeName, topicTitle }), [employeeName, topicTitle]);
  const queued = sync.items.filter((i) => i.status !== "synced");

  async function begin(templateId: string) {
    if (!project || !me || !dir) return setPickOpen(true);
    setStarting(templateId);
    router.push(await beginForm(adapter, templateId, project, me, dir.employees));
  }

  if (!me) return null;
  const now = new Date();

  return (
    <Screen title="Home" wide>
      <div className="mx-auto max-w-[1180px] lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
        <div className="min-w-0">
          <section className="pt-3 lg:pt-2">
            <div className="label-mono">{now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</div>
            <h1 className="mt-2 text-[34px] leading-[1.05] font-semibold tracking-[-0.03em] lg:text-[40px]">
              {greeting(now)}, {me.firstName}.
            </h1>
            <p className="mt-1.5 text-[15px] text-ink-3">{ROLE_LABEL[primaryRole(me)]}</p>
          </section>

          {field ? (
            <FieldToday project={project} weather={weather} onPick={() => setPickOpen(true)} me={me} tiles={tiles} today={today} week={week} drafts={myDrafts} begin={begin} starting={starting} />
          ) : office ? (
            <OfficeToday today={today} week={week} />
          ) : (
            <EmployeeToday me={me} begin={begin} starting={starting} tiles={tiles} project={project} onPick={() => setPickOpen(true)} weather={weather} />
          )}

          {(myDrafts.length > 0 || queued.length > 0) && (
            <section className="mt-10" aria-labelledby="continue">
              <h2 id="continue" className="label-mono pb-2">
                On this phone
              </h2>
              <ul className="divide-y divide-hair border-y border-hair">
                {queued.map((i) => (
                  <li key={i.id} className="flex min-h-[64px] items-center gap-3 py-3">
                    <Icon name="cloud-up" size={22} className="shrink-0 text-ink-3" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[16px] font-semibold">{i.label}</div>
                      <div className="text-[13.5px] text-ink-3">Queued {relTime(i.createdAt)}</div>
                    </div>
                    <SyncBadge state={itemState(i)} />
                  </li>
                ))}
                {myDrafts.map((d) => {
                  const t = findTemplate(d.templateId);
                  if (!t) return null;
                  const p = progress(t, d.values, d.signatures);
                  return (
                    <li key={d.id}>
                      <Link href={`/forms/fill/?d=${d.id}`} className="flex min-h-[64px] items-center gap-3 py-3">
                        <ProgressRing ratio={p.ratio} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[16px] font-semibold">
                            {d.revisionOf ? "Revising " : ""}
                            {t.name}
                          </div>
                          <div className="truncate text-[13.5px] text-ink-3">
                            {d.context.project.number} · saved {relTime(new Date(d.updatedAt).getTime())}
                          </div>
                        </div>
                        <span className="text-[14px] font-semibold text-ink-2">Continue</span>
                        <Icon name="chev-r" size={20} className="text-ink-4" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <aside className="mt-10 space-y-10 lg:mt-0 lg:pt-3">
          <OpenActions inspections={inspections} meId={office ? null : me.id} />
          {office && <Owed week={week} meId={me.id} />}
          {!office && <section aria-labelledby="recent">
            <div className="flex items-baseline justify-between pb-1">
              <h2 id="recent" className="label-mono">
                Your recent forms
              </h2>
              {tiles.includes("my_forms") && (
                <Link href="/forms/?tab=mine" className="-mr-2 inline-flex h-11 items-center px-2 text-[14px] font-semibold text-ink-3 hover:text-ink">
                  See all
                </Link>
              )}
            </div>
            {recent === null ? (
              <div className="space-y-3 border-y border-hair py-4">
                <div className="skeleton h-4 w-3/4" />
                <div className="skeleton h-4 w-1/2" />
              </div>
            ) : recent.length === 0 ? (
              <p className="border-y border-hair py-5 text-[14.5px] text-ink-3">Nothing submitted yet.</p>
            ) : (
              <ul className="divide-y divide-hair border-y border-hair">
                {recent.map((s) => {
                  const t = findTemplate(s.templateId);
                  const sum = t ? summarize(t, s.values, lookups) : "";
                  return (
                    <li key={s.id}>
                      <Link href={`/forms/view/?id=${s.id}`} className="flex min-h-[60px] items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[15px] font-semibold">{t?.name}</div>
                          <div className="tnum truncate text-[13px] text-ink-3">
                            {s.context.project.number} · {fmtDate(s.formDate)}
                            {sum ? ` · ${sum}` : ""}
                          </div>
                        </div>
                        {s.status === "needs_signatures" && <Pill tone="warn">Signatures</Pill>}
                        <Icon name="chev-r" size={18} className="shrink-0 text-ink-4" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>}
          {sync.lastSyncedAt && <p className="-mt-6 text-[13px] text-ink-3">Last sync {relTime(sync.lastSyncedAt)}</p>}
        </aside>
      </div>
      <ProjectPicker open={pickOpen} onClose={() => setPickOpen(false)} onPick={(p) => setProjectId(p.id)} value={project?.id} />
    </Screen>
  );
}

/* ---------- field roles ---------- */

function ProjectBar({ project, weather, onPick }: { project: Project; weather: WeatherReading | null; onPick: () => void }) {
  if (!project) return <p className="mt-7 border-y border-hair py-5 text-[15px] text-ink-3">You’re not assigned to an active project. An administrator can add you to one.</p>;
  return (
    <section className="mt-7 border-y border-hair" aria-label="Current project">
      <button onClick={onPick} className="group flex w-full items-center gap-3 py-4 text-left" data-testid="project-switch">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[13px] font-medium text-accent-ink">{project.number}</span>
            <span className="label-mono text-[10.5px]">Project</span>
          </div>
          <div className="mt-0.5 line-clamp-2 text-[19px] leading-tight font-semibold tracking-[-0.015em]">{project.name}</div>
          <div className="mt-1 text-[14.5px] text-ink-3">
            {project.address.line1}, {project.address.city}
          </div>
        </div>
        <span className="flex h-11 items-center gap-1 rounded-full px-3 text-[14px] font-semibold text-ink-2 group-hover:bg-ink/[0.05]">
          Change <Icon name="chev-d" size={18} />
        </span>
      </button>
      <div className="flex items-center justify-between gap-3 border-t border-hair py-3 text-[14.5px]">
        <WeatherInline w={weather} loading={!weather} />
      </div>
    </section>
  );
}

function Row({ icon, tone, title, sub, href, action, testid }: { icon: string; tone?: string; title: string; sub: string; href: string; action?: string; testid?: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-[64px] items-center gap-3 py-2.5" data-testid={testid}>
        <Icon name={icon} size={22} className={cx("shrink-0", tone ?? "text-ink-3")} />
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-semibold">{title}</div>
          <div className="truncate text-[13.5px] text-ink-3">{sub}</div>
        </div>
        {action ? <span className="text-[14.5px] font-semibold text-ink-2">{action}</span> : null}
        <Icon name="chev-r" size={20} className="shrink-0 text-ink-4" />
      </Link>
    </li>
  );
}

function FieldToday({
  project,
  weather,
  onPick,
  me,
  tiles,
  today,
  week,
  drafts,
  begin,
  starting,
}: {
  project: Project;
  weather: WeatherReading | null;
  onPick: () => void;
  me: Employee;
  tiles: Tile[];
  today: Submission[] | null;
  week: Submission[];
  drafts: Draft[];
  begin: (id: string) => void;
  starting: string | null;
}) {
  const { topicTitle } = useApp();
  const canDaily = canStart(me, "daily-report") && tiles.includes("forms");
  const onJob = (s: Submission) => s.projectId === project?.id;
  const filed = today?.filter((s) => onJob(s) && s.templateId === "daily-report") ?? [];
  const dailyDraft = drafts.find((d) => d.templateId === "daily-report" && d.projectId === project?.id && !d.revisionOf);
  const talk = week.filter((s) => onJob(s) && s.templateId === "toolbox-talk")[0];
  const owed = week.filter((s) => onJob(s) && s.status === "needs_signatures");
  const quick = ["toolbox-talk", "pre-task-plan", "jha", "site-inspection"].filter((id) => canStart(me, id));

  return (
    <>
      <ProjectBar project={project} weather={weather} onPick={onPick} />
      {project && (
        <section className="mt-6" aria-label={`Today on ${project.number}`}>
          {canDaily &&
            (dailyDraft ? (
              <Link
                href={`/forms/fill/?d=${dailyDraft.id}`}
                data-testid="start-daily"
                className="press flex h-16 w-full items-center justify-between gap-3 rounded-[16px] bg-accent px-5 text-[18px] font-semibold text-ink hover:bg-accent-2"
              >
                <span className="flex items-center gap-3">
                  <Icon name="daily" size={26} />
                  Continue Daily Report
                </span>
                <span className="tnum text-[15px]">{Math.round(progress(findTemplate("daily-report")!, dailyDraft.values, dailyDraft.signatures).ratio * 100)}%</span>
              </Link>
            ) : filed.length ? (
              <div className="flex min-h-16 items-center gap-3 rounded-[16px] bg-ok-wash px-4 py-3 text-ok" data-testid="daily-filed">
                <Icon name="check" size={24} strokeWidth={2.25} />
                <div className="min-w-0 flex-1">
                  <div className="text-[16.5px] font-semibold">Daily Report filed</div>
                  <div className="text-[14px] text-[#2d6b4c]">
                    {fmtTime(filed[0].submittedAt)} by {filed[0].submittedByName}
                  </div>
                </div>
                <Link href={`/forms/view/?id=${filed[0].id}`} className="inline-flex h-11 items-center rounded-full px-3 text-[15px] font-semibold hover:bg-white/50">
                  View
                </Link>
              </div>
            ) : (
              <Button variant="accent" size="xl" block className="justify-between px-5 text-left" onClick={() => begin("daily-report")} loading={starting === "daily-report"} data-testid="start-daily">
                <span className="flex items-center gap-3">
                  <Icon name="daily" size={26} />
                  Start Daily Report
                </span>
                <Icon name="arrow" size={22} />
              </Button>
            ))}

          <ul className="mt-4 divide-y divide-hair border-y border-hair">
            {tiles.includes("toolbox") && (
              <Row
                icon="toolbox"
                tone={talk ? "text-ok" : undefined}
                title={talk ? "Toolbox talk done this week" : "No toolbox talk this week"}
                sub={talk ? `${fmtDate(talk.formDate, { weekday: "short", month: "short", day: "numeric" })} · ${topicTitle(String(talk.values.topic ?? ""))}` : "Pick a topic and run it before work starts"}
                href="/toolbox/"
                action={talk ? undefined : "Start"}
                testid="tile-toolbox"
              />
            )}
            {owed.length > 0 && (
              <Row icon="pen" tone="text-warn" title={`${owed.length} form${owed.length === 1 ? "" : "s"} need signatures`} sub={`${findTemplate(owed[0].templateId)?.name} · ${fmtDate(owed[0].formDate)}`} href={`/forms/view/?id=${owed[0].id}`} />
            )}
            {tiles.includes("incident") && <Row icon="nearmiss" tone="text-accent-ink" title="Report an incident or near miss" sub="Two minutes. Works with no signal." href="/forms/?cat=incident" testid="tile-incident" />}
          </ul>

          {quick.length > 0 && (
            <div className="mt-8">
              <div className="flex items-baseline justify-between pb-2">
                <h2 className="label-mono">Start a form</h2>
                <Link href="/forms/" className="-mr-2 inline-flex h-11 items-center px-2 text-[14px] font-semibold text-ink-3 hover:text-ink" data-testid="tile-forms">
                  All forms
                </Link>
              </div>
              {/* A hairline 2×2 grid rather than four boxed buttons. */}
              <div className="grid grid-cols-2 border-y border-hair [&>*]:border-hair [&>*:nth-child(n+3)]:border-t [&>*:nth-child(odd)]:border-r">
                {quick.map((id) => {
                  const t = findTemplate(id)!;
                  const short: Record<string, string> = { "toolbox-talk": "Toolbox talk", "pre-task-plan": "Pre-task plan", jha: "JHA", "site-inspection": "Inspection" };
                  return (
                    <Button key={id} variant="ghost" size="lg" block icon={t.icon} aria-label={`Start ${t.name}`} loading={starting === id} onClick={() => begin(id)} className="h-16 justify-start rounded-none px-3 text-[15.5px]" data-testid={`quick-${id}`}>
                      <span className="truncate">{short[id] ?? t.name}</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
    </>
  );
}

function EmployeeToday({
  me,
  begin,
  starting,
  tiles,
  project,
  onPick,
  weather,
}: {
  me: Employee;
  begin: (id: string) => void;
  starting: string | null;
  tiles: Tile[];
  project: Project;
  onPick: () => void;
  weather: WeatherReading | null;
}) {
  const startable = TEMPLATES.filter((t) => canStart(me, t.id) && (t.category === "incident" ? tiles.includes("incident") : tiles.includes("forms")));
  return (
    <>
      {project && <ProjectBar project={project} weather={weather} onPick={onPick} />}
      {startable.length > 0 && (
        <div className="mt-8">
          <div className="flex items-baseline justify-between pb-2">
            <h2 className="label-mono">Start a form</h2>
            <Link href="/forms/" className="-mr-2 inline-flex h-11 items-center px-2 text-[14px] font-semibold text-ink-3 hover:text-ink" data-testid="tile-forms">
              All forms
            </Link>
          </div>
          <ul className="divide-y divide-hair border-y border-hair">
            {startable.map((t) => (
              <li key={t.id}>
                <button onClick={() => begin(t.id)} className="flex min-h-[64px] w-full items-center gap-3 py-2.5 text-left" disabled={!!starting}>
                  <Icon name={t.icon} size={22} className={cx("shrink-0", t.category === "incident" ? "text-accent-ink" : "text-ink-3")} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold">{t.name}</span>
                    <span className="block truncate text-[13.5px] text-ink-3">{t.description}</span>
                  </span>
                  <Icon name="chev-r" size={20} className="text-ink-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {tiles.includes("library") && (
        <ul className="mt-4 border-b border-hair">
          <Row icon="library" title="Safety library" sub="Manual, SDS sheets, policies, emergency plan" href="/library/" testid="tile-library" />
        </ul>
      )}
    </>
  );
}

/* ---------- office roles ---------- */

function OfficeToday({ today, week }: { today: Submission[] | null; week: Submission[] }) {
  const { dir, me, employeeName, topicTitle } = useApp();
  if (!dir || !me) return null;
  const lookups = { employeeName, topicTitle };
  const active = dir.projects.filter((p) => p.status === "active");
  // On a weekend, look at the last workday instead of an empty Saturday.
  const ref = new Date();
  while (ref.getDay() === 0 || ref.getDay() === 6) ref.setDate(ref.getDate() - 1);
  const refDay = ymd(ref);
  const isToday = refDay === ymd(new Date());
  const dayLabel = isToday ? "today" : fmtDate(refDay, { weekday: "short", month: "short", day: "numeric" });
  const reported = new Set(week.filter((s) => s.templateId === "daily-report" && s.formDate === refDay).map((s) => s.projectId));
  const missing = active.filter((p) => !reported.has(p.id));
  const incidents = week.filter((s) => s.templateId === "incident" || s.templateId === "near-miss");
  const owed = week.filter((s) => s.status === "needs_signatures");

  return (
    <div className="mt-8 space-y-10" data-testid="office-today">
      <div className="grid grid-cols-3 divide-x divide-hair border-y border-hair">
        {[
          ["Daily reports", today === null ? "…" : `${reported.size}/${active.length}`, `active jobs, ${dayLabel}`],
          ["Incidents", String(incidents.length), "last 7 days"],
          ["Signatures", String(owed.length), "owed, 7 days"],
        ].map(([k, v, sub]) => (
          <div key={k} className="px-3 py-4 first:pl-0">
            <div className="tnum text-[28px] leading-none font-semibold tracking-[-0.02em]">{v}</div>
            <div className="mt-1.5 text-[13.5px] leading-tight font-medium">{k}</div>
            <div className="text-[12.5px] text-ink-3">{sub}</div>
          </div>
        ))}
      </div>

      <section aria-labelledby="missing">
        <h2 id="missing" className="label-mono pb-2">
          {isToday ? "No daily report yet today" : `No daily report for ${dayLabel}`}
        </h2>
        {today === null ? (
          <div className="skeleton h-4 w-2/3" />
        ) : missing.length === 0 ? (
          <p className="border-y border-hair py-4 text-[15px] text-ok">Every active job has filed {isToday ? "today" : `for ${dayLabel}`}.</p>
        ) : (
          <ul className="divide-y divide-hair border-y border-hair">
            {missing.slice(0, 6).map((p) => (
              <li key={p.id} className="flex min-h-[56px] items-center gap-3 py-2.5">
                <span className="w-[58px] shrink-0 font-mono text-[13px] text-ink-3">{p.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15.5px] font-semibold">{p.name}</span>
                  <span className="block truncate text-[13px] text-ink-3">Superintendent: {p.superintendentId ? employeeName(p.superintendentId) : "—"}</span>
                </span>
              </li>
            ))}
            {missing.length > 6 && <li className="py-3 text-[14px] text-ink-3">and {missing.length - 6} more</li>}
          </ul>
        )}
      </section>

      <section aria-labelledby="incidents">
        <div className="flex items-baseline justify-between pb-1">
          <h2 id="incidents" className="label-mono">
            Incidents and near misses · 7 days
          </h2>
          <Link href="/records/" className="-mr-2 inline-flex h-11 items-center px-2 text-[14px] font-semibold text-ink-3 hover:text-ink">
            Records
          </Link>
        </div>
        {incidents.length === 0 ? (
          <p className="border-y border-hair py-4 text-[15px] text-ink-3">None reported.</p>
        ) : (
          <ul className="divide-y divide-hair border-y border-hair">
            {incidents.slice(0, 6).map((s) => {
              const t = findTemplate(s.templateId)!;
              const serious = ["serious", "fatal", "lost_time", "medical"].includes(String(s.values.severity ?? s.values.potential ?? ""));
              return (
                <li key={s.id}>
                  <Link href={`/forms/view/?id=${s.id}`} className="flex min-h-[60px] items-center gap-3 py-2.5">
                    <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", serious ? "bg-bad" : "bg-warn")} aria-label={serious ? "Serious" : "Minor"} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15.5px] font-semibold">{t.name}</div>
                      <div className="truncate text-[13px] text-ink-3">
                        {s.context.project.number} · {fmtDate(s.formDate)} · {summarize(t, s.values, lookups)}
                      </div>
                    </div>
                    <Icon name="chev-r" size={18} className="text-ink-4" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

    </div>
  );
}

/** Corrective actions from inspections that aren't closed yet. Office roles see every job they can see; field roles see their own. */
function OpenActions({ inspections, meId }: { inspections: Submission[]; meId: string | null }) {
  const { employeeName } = useApp();
  const todayYmd = ymd(new Date());
  const open = inspections
    .flatMap((s) => (((s.values.corrective as TableRow[]) ?? []).filter((r) => r.status === "open" && (!meId || r.owner === meId)).map((r) => ({ s, r }))))
    .sort((a, b) => String(a.r.due ?? "").localeCompare(String(b.r.due ?? "")));
  if (meId && open.length === 0) return null;
  return (
    <section aria-labelledby="actions-h" data-testid="open-actions">
      <h2 id="actions-h" className="label-mono flex items-center gap-2 pb-2">
        {meId ? "Actions assigned to you" : "Open corrective actions"}
        <span className="tnum text-ink-4">{open.length}</span>
      </h2>
      {open.length === 0 ? (
        <p className="border-y border-hair py-4 text-[14.5px] text-ink-3">Nothing open from the last 30 days of inspections.</p>
      ) : (
        <ul className="divide-y divide-hair border-y border-hair">
          {open.slice(0, 5).map(({ s, r }) => {
            const late = r.due && r.due < todayYmd;
            return (
              <li key={`${s.id}-${r._id}`}>
                <Link href={`/forms/view/?id=${s.id}`} className="flex min-h-[60px] items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-[15px] leading-snug font-semibold">{r.issue}</div>
                    <div className="tnum truncate text-[13px] text-ink-3">
                      {s.context.project.number} · {r.owner ? employeeName(r.owner) : "Unassigned"} ·{" "}
                      <span className={cx(late && "font-semibold text-bad")}>{r.due ? `${late ? "overdue, " : "due "}${fmtDate(r.due)}` : "no due date"}</span>
                    </div>
                  </div>
                  <Icon name="chev-r" size={18} className="shrink-0 text-ink-4" />
                </Link>
              </li>
            );
          })}
          {open.length > 5 && <li className="py-3 text-[14px] text-ink-3">and {open.length - 5} more</li>}
        </ul>
      )}
    </section>
  );
}

/** Records from the last week still missing signatures, and whose. */
function Owed({ week, meId }: { week: Submission[]; meId: string }) {
  const owed = week.filter((s) => s.status === "needs_signatures");
  return (
    <section aria-labelledby="owed">
      <h2 id="owed" className="label-mono flex items-center gap-2 pb-2">
        Waiting on signatures <span className="tnum text-ink-4">{owed.length}</span>
      </h2>
      {owed.length === 0 ? (
        <p className="border-y border-hair py-4 text-[14.5px] text-ink-3">Every record from the last 7 days is signed.</p>
      ) : (
        <ul className="divide-y divide-hair border-y border-hair">
          {owed.slice(0, 5).map((s) => {
            const t = findTemplate(s.templateId);
            const slots = t ? slotsNeedingSignature(t, s.signatures, s.values) : [];
            const who = slots.map((sl) => (sl.who === "submitter" ? (s.submittedBy === meId ? "you" : s.submittedByName) : sl.label.toLowerCase())).join(", ");
            return (
              <li key={s.id}>
                <Link href={`/forms/view/?id=${s.id}`} className="flex min-h-[60px] items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold">{t?.name}</div>
                    <div className="tnum truncate text-[13px] text-ink-3">
                      {s.context.project.number} · {fmtDate(s.formDate)} · needs {who}
                    </div>
                  </div>
                  <Icon name="chev-r" size={18} className="shrink-0 text-ink-4" />
                </Link>
              </li>
            );
          })}
          {owed.length > 5 && <li className="py-3 text-[14px] text-ink-3">and {owed.length - 5} more</li>}
        </ul>
      )}
    </section>
  );
}

function ProgressRing({ ratio }: { ratio: number }) {
  const r = 10;
  const c = 2 * Math.PI * r;
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" className="shrink-0 -rotate-90" aria-label={`${Math.round(ratio * 100)}% complete`}>
      <circle cx="13" cy="13" r={r} fill="none" stroke="var(--color-hair)" strokeWidth="3" />
      <circle cx="13" cy="13" r={r} fill="none" stroke="var(--color-accent)" strokeWidth="3" strokeDasharray={c} strokeDashoffset={c * (1 - ratio)} strokeLinecap="round" />
    </svg>
  );
}
