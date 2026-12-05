"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ProjectPicker } from "@/components/project-picker";
import { Screen } from "@/components/shell";
import { Icon } from "@/components/icons";
import { SyncBadge, itemState } from "@/components/sync";
import { Button, cx, fmtDate, relTime } from "@/components/ui";
import { WeatherInline } from "@/components/weather";
import { ROLE_LABEL, primaryRole } from "@/lib/access";
import { startDraft } from "@/lib/app/drafts";
import { useApp } from "@/lib/app/store";
import { getWeather } from "@/lib/conditions";
import { drafts as draftStore } from "@/lib/device/db";
import { progress } from "@/lib/forms/engine";
import { findTemplate } from "@/lib/forms/templates";
import type { Draft, Submission, Tile, WeatherReading } from "@/lib/data/types";

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening";
}

export default function HomePage() {
  const { me, project, setProjectId, tiles, dir, adapter, sync, syncTick, engine } = useApp();
  const router = useRouter();
  const [pickOpen, setPickOpen] = useState(false);
  const [weather, setWeather] = useState<WeatherReading | null>(null);
  const [myDrafts, setDrafts] = useState<Draft[]>([]);
  const [recent, setRecent] = useState<Submission[] | null>(null);
  const [attention, setAttention] = useState<Submission[]>([]);
  const [starting, setStarting] = useState<string | null>(null);

  useEffect(() => {
    if (!project) return;
    setWeather(null);
    getWeather(project).then(setWeather);
  }, [project]);

  useEffect(() => {
    draftStore.list().then((d) => setDrafts(d.filter((x) => x.state === "editing")));
  }, [syncTick]);

  useEffect(() => {
    if (!adapter || !me) return;
    adapter.listSubmissions({ employeeIds: [me.id] }).then((r) => setRecent(r.slice(0, 5)));
    if (tiles.includes("records")) adapter.listSubmissions({ status: ["needs_signatures"] }).then((r) => setAttention(r.slice(0, 4)));
  }, [adapter, me, tiles, syncTick]);

  const canDaily = me && findTemplate("daily-report")?.roles?.some((r) => me.roles.includes(r)) && tiles.includes("forms");
  const queued = sync.items.filter((i) => i.status !== "synced" && i.kind === "submission");

  async function begin(templateId: string) {
    if (!project || !me || !dir) return;
    setStarting(templateId);
    const d = await startDraft(templateId, project, me, dir.employees);
    router.push(`/forms/fill/?d=${d.id}`);
  }

  const now = new Date();
  const tileDefs = useMemo(() => buildTiles(tiles, myDrafts.length, attention.length, dir?.topics.filter((t) => t.active).length ?? 0), [tiles, myDrafts.length, attention.length, dir]);

  if (!me) return null;
  return (
    <Screen title="Home" hideTitleOnDesktop wide>
      <div className="mx-auto max-w-[1180px] lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
        <div className="min-w-0">
          <section className="pt-3 lg:pt-2">
            <div className="label-mono">{now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</div>
            <h1 className="mt-2 text-[34px] leading-[1.05] font-semibold tracking-[-0.03em] lg:text-[40px]">
              {greeting(now)}, {me.firstName}.
            </h1>
            <p className="mt-1.5 text-[15px] text-ink-3">{ROLE_LABEL[primaryRole(me)]}</p>
          </section>

          {project ? (
            <section className="mt-7 border-y border-hair" aria-label="Current project">
              <button onClick={() => setPickOpen(true)} className="group flex w-full items-center gap-3 py-4 text-left" data-testid="project-switch">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[13px] font-medium text-accent-ink">{project.number}</span>
                    <span className="label-mono text-[10.5px]">Project</span>
                  </div>
                  <div className="mt-0.5 truncate text-[19px] font-semibold tracking-[-0.015em]">{project.name}</div>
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
          ) : (
            <p className="mt-7 border-y border-hair py-5 text-[15px] text-ink-3">You’re not assigned to an active project. An administrator can add you to one.</p>
          )}

          {canDaily && project && (
            <Button
              variant="accent"
              size="xl"
              block
              className="mt-6 justify-between px-5 text-left"
              onClick={() => begin("daily-report")}
              loading={starting === "daily-report"}
              data-testid="start-daily"
            >
              <span className="flex items-center gap-3">
                <Icon name="daily" size={26} />
                Start Daily Report
              </span>
              <Icon name="arrow" size={22} />
            </Button>
          )}

          <nav aria-label="Tools" className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-[18px] bg-hair shadow-[0_0_0_1px_var(--color-hair)] sm:grid-cols-3">
            {tileDefs.map((t, i) => (
              <Link
                key={t.href + t.label}
                href={t.href}
                data-testid={`tile-${t.tile}`}
                className={cx("press group flex min-h-[124px] flex-col justify-between bg-surface p-4 hover:bg-[#fdfcfa] active:bg-paper", i === tileDefs.length - 1 && lastSpan(tileDefs.length))}
              >
                <span className={cx("flex h-11 w-11 items-center justify-center rounded-full", t.urgent ? "bg-accent-wash text-accent-ink" : "bg-ink/[0.05] text-ink")}>
                  <Icon name={t.icon} size={24} />
                </span>
                <span>
                  <span className="block text-[16.5px] leading-tight font-semibold tracking-[-0.01em]">{t.label}</span>
                  {t.meta && <span className="mt-0.5 block text-[13.5px] text-ink-3">{t.meta}</span>}
                </span>
              </Link>
            ))}
          </nav>

          {(myDrafts.length > 0 || queued.length > 0) && (
            <section className="mt-10" aria-labelledby="continue">
              <h2 id="continue" className="label-mono pb-2">
                On this phone
              </h2>
              <ul className="divide-y divide-hair border-y border-hair">
                {queued.map((i) => (
                  <li key={i.id} className="flex min-h-[64px] items-center gap-3 py-3">
                    <Icon name="device" size={22} className="text-ink-3" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[16px] font-semibold">{i.label}</div>
                      <div className="text-[13.5px] text-ink-3">Submitted {relTime(i.createdAt)}</div>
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
                        <SyncBadge state="draft" label="Draft" />
                        <Icon name="chev-r" size={20} className="text-ink-4" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <aside className="mt-10 lg:mt-[92px]">
          {attention.length > 0 && (
            <section className="mb-10" aria-labelledby="attention">
              <h2 id="attention" className="label-mono flex items-center gap-2 pb-2">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Awaiting re-signature
              </h2>
              <ul className="divide-y divide-hair border-y border-hair">
                {attention.map((s) => (
                  <li key={s.id}>
                    <Link href={`/forms/view/?id=${s.id}`} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px] font-semibold">{findTemplate(s.templateId)?.name}</div>
                        <div className="tnum truncate text-[13px] text-ink-3">
                          {s.context.project.number} · {fmtDate(s.formDate)} · revised by {s.revisedByName}
                        </div>
                      </div>
                      <Icon name="chev-r" size={18} className="text-ink-4" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="recent">
            <div className="flex items-baseline justify-between pb-2">
              <h2 id="recent" className="label-mono">
                Your recent forms
              </h2>
              {tiles.includes("my_forms") && (
                <Link href="/forms/?tab=mine" className="text-[13.5px] font-semibold text-ink-3 hover:text-ink">
                  All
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
                {recent.map((s) => (
                  <li key={s.id}>
                    <Link href={`/forms/view/?id=${s.id}`} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px] font-semibold">{findTemplate(s.templateId)?.name}</div>
                        <div className="tnum truncate text-[13px] text-ink-3">
                          {s.context.project.number} · {fmtDate(s.submittedAt)}
                        </div>
                      </div>
                      <SyncBadge state="synced" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {engine && sync.lastSyncedAt && <p className="mt-4 text-[13px] text-ink-4">Last sync {relTime(sync.lastSyncedAt)}</p>}
        </aside>
      </div>
      <ProjectPicker open={pickOpen} onClose={() => setPickOpen(false)} onPick={(p) => setProjectId(p.id)} value={project?.id} />
    </Screen>
  );
}

/** The last tile stretches to fill the row, so the grid never shows an empty cell. */
function lastSpan(n: number) {
  const phone = n % 2 === 1 ? "col-span-2" : "";
  const wide = n % 3 === 1 ? "sm:col-span-3" : n % 3 === 2 ? "sm:col-span-2" : "sm:col-span-1";
  return cx(phone, wide);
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

function buildTiles(tiles: Tile[], drafts: number, attention: number, topics: number) {
  const out: { tile: Tile; href: string; label: string; icon: string; meta?: string; urgent?: boolean }[] = [];
  if (tiles.includes("forms")) out.push({ tile: "forms", href: "/forms/", label: "Safety forms", icon: "forms", meta: "11 forms" });
  if (tiles.includes("toolbox")) out.push({ tile: "toolbox", href: "/toolbox/", label: "Toolbox talks", icon: "toolbox", meta: `${topics} topics` });
  if (tiles.includes("incident")) out.push({ tile: "incident", href: "/forms/?cat=incident", label: "Report incident", icon: "nearmiss", meta: "Incident or near miss", urgent: true });
  if (tiles.includes("library")) out.push({ tile: "library", href: "/library/", label: "Safety library", icon: "library", meta: "Manual, SDS, policies" });
  if (tiles.includes("my_forms")) out.push({ tile: "my_forms", href: "/forms/?tab=mine", label: "My forms", icon: "history", meta: drafts ? `${drafts} in progress` : "Drafts and sent" });
  if (tiles.includes("records")) out.push({ tile: "records", href: "/records/", label: "Records", icon: "records", meta: attention ? `${attention} need signatures` : "Search and download" });
  if (tiles.includes("people")) out.push({ tile: "people", href: "/admin/people/", label: "People & access", icon: "people", meta: "Roles, tiles, projects" });
  if (tiles.includes("projects")) out.push({ tile: "projects", href: "/admin/projects/", label: "Projects", icon: "building", meta: "Jobs and divisions" });
  if (tiles.includes("library_admin")) out.push({ tile: "library_admin", href: "/library/?manage=1", label: "Manage library", icon: "upload", meta: "Upload and organize" });
  return out;
}
