"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { ProjectPicker } from "@/components/project-picker";
import { Screen } from "@/components/shell";
import { Icon } from "@/components/icons";
import { SyncBadge, itemState } from "@/components/sync";
import { Empty, Pill, Spinner, cx, deviceWord, fmtDate, relTime } from "@/components/ui";
import { beginForm } from "@/lib/app/drafts";
import { useApp } from "@/lib/app/store";
import type { Draft, Submission } from "@/lib/data/types";
import { drafts as draftStore } from "@/lib/device/db";
import { awaitingApprovalOnly, progress, summarize } from "@/lib/forms/engine";
import { CATEGORY_LABEL, type FormCategory, type FormTemplate } from "@/lib/forms/schema";
import { TEMPLATES, findTemplate } from "@/lib/forms/templates";

export default function FormsPage() {
  return (
    <Suspense fallback={null}>
      <Forms />
    </Suspense>
  );
}

const ORDER: FormCategory[] = ["daily", "training", "planning", "inspection", "permit", "incident"];

function Forms() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") === "mine" ? "mine" : "new";
  const cat = params.get("cat") as FormCategory | null;
  const { tiles } = useApp();
  const canNew = tiles.includes("forms") || tiles.includes("incident");
  const canMine = tiles.includes("my_forms") || tiles.includes("forms");

  return (
    <Screen title="Forms">
      <div className="pt-2 pb-6">
        <h1 className="text-[30px] leading-[1.08] font-semibold tracking-[-0.025em] lg:text-[32px]">Forms</h1>
      </div>
      {canNew && canMine && (
        <div role="tablist" aria-label="Forms" className="mb-6 flex gap-1 border-b border-hair">
          {(
            [
              ["new", "New form"],
              ["mine", "My forms"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => router.replace(k === "mine" ? "/forms/?tab=mine" : "/forms/")}
              className={cx("relative h-12 px-3 text-[15.5px] font-semibold", tab === k ? "text-ink" : "text-ink-3 hover:text-ink")}
            >
              {label}
              {tab === k && <span className="absolute inset-x-3 -bottom-px h-[2px] rounded-full bg-ink" />}
            </button>
          ))}
        </div>
      )}
      {tab === "new" && canNew ? <NewForm cat={cat} /> : <MyForms />}
    </Screen>
  );
}

function NewForm({ cat }: { cat: FormCategory | null }) {
  const { me, project, setProjectId, tiles, dir, adapter } = useApp();
  const router = useRouter();
  const [pick, setPick] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);

  const allowed = useMemo(
    () =>
      TEMPLATES.filter((t) => {
        if (!me) return false;
        if (t.roles && !t.roles.some((r) => me.roles.includes(r))) return false;
        if (t.category === "incident") return tiles.includes("incident") || tiles.includes("forms");
        return tiles.includes("forms");
      }),
    [me, tiles],
  );
  const groups = ORDER.filter((c) => !cat || c === cat)
    .map((c) => [c, allowed.filter((t) => t.category === c)] as const)
    .filter(([, list]) => list.length);

  async function begin(t: FormTemplate) {
    if (!project || !me || !dir) return setPick(true);
    setStarting(t.id);
    router.push(await beginForm(adapter, t.id, project, me, dir.employees));
  }

  return (
    <>
      <button onClick={() => setPick(true)} className="mb-8 flex w-full items-center gap-3 border-y border-hair py-3.5 text-left" data-testid="forms-project">
        <Icon name="building" size={22} className="text-ink-3" />
        <span className="min-w-0 flex-1">
          <span className="label-mono block text-[10.5px]">Filing on</span>
          {project ? (
            <span className="block truncate text-[16.5px] font-semibold">
              <span className="font-mono text-[14px] font-medium text-accent-ink">{project.number}</span> {project.name}
            </span>
          ) : (
            <span className="block text-[16px] font-semibold">Choose a project</span>
          )}
        </span>
        <span className="flex h-11 items-center gap-1 rounded-full px-2 text-[14px] font-semibold text-ink-2">
          Change <Icon name="chev-d" size={18} />
        </span>
      </button>

      {cat && (
        <div className="mb-6 flex items-center gap-2">
          <Pill tone="accent">{CATEGORY_LABEL[cat]}</Pill>
          <Link href="/forms/" className="text-[14px] font-semibold text-ink-3 hover:text-ink">
            Show all forms
          </Link>
        </div>
      )}

      <div className="space-y-9">
        {groups.map(([c, list]) => (
          <section key={c} aria-labelledby={`cat-${c}`}>
            <h2 id={`cat-${c}`} className="label-mono pb-2">
              {CATEGORY_LABEL[c]}
            </h2>
            <ul className="divide-y divide-hair border-y border-hair lg:grid lg:grid-cols-2 lg:gap-x-10 lg:divide-y-0 lg:border-b-0">
              {list.map((t) => (
                <li key={t.id} className="lg:border-b lg:border-hair">
                  <button
                    onClick={() => begin(t)}
                    disabled={!!starting}
                    data-testid={`start-${t.id}`}
                    className="press group flex min-h-[76px] w-full items-center gap-4 py-3.5 text-left"
                  >
                    <span className={cx("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", c === "incident" ? "bg-accent-wash text-accent-ink" : "bg-ink/[0.05] text-ink")}>
                      {starting === t.id ? <Spinner /> : <Icon name={t.icon} size={24} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[17px] leading-tight font-semibold tracking-[-0.01em]">{t.name}</span>
                      <span className="mt-0.5 line-clamp-2 block text-[14px] leading-snug text-ink-3">{t.description}</span>
                    </span>
                    <span className="tnum hidden shrink-0 text-[13px] text-ink-4 sm:block">{t.minutes} min</span>
                    <Icon name="chev-r" size={20} className="shrink-0 text-ink-4 transition-transform group-hover:translate-x-0.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <ProjectPicker open={pick} onClose={() => setPick(false)} onPick={(p) => setProjectId(p.id)} value={project?.id} />
    </>
  );
}

function MyForms() {
  const { me, adapter, sync, syncTick, employeeName, topicTitle } = useApp();
  const [mine, setMine] = useState<Draft[]>([]);
  const [sent, setSent] = useState<Submission[] | null>(null);

  useEffect(() => {
    if (me) draftStore.list(me.id).then((d) => setMine(d.filter((x) => x.state === "editing" && !x.untouched)));
  }, [syncTick, me]);
  useEffect(() => {
    if (adapter && me) adapter.listSubmissions({ employeeIds: [me.id] }).then(setSent).catch(() => setSent([]));
  }, [adapter, me, syncTick]);

  const outbox = sync.items.filter((i) => i.status !== "synced");
  const lookups = { employeeName, topicTitle };

  return (
    <div className="space-y-10">
      {(mine.length > 0 || outbox.length > 0) && (
        <section aria-labelledby="device">
          <h2 id="device" className="label-mono pb-2">
            On this {deviceWord()}
          </h2>
          <ul className="divide-y divide-hair border-y border-hair">
            {outbox.map((i) => (
              <li key={i.id} className="flex min-h-[68px] items-center gap-3 py-3" data-testid="outbox-row">
                <Icon name={i.status === "failed" ? "alert" : "cloud-up"} size={22} className="shrink-0 text-ink-3" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[16px] font-semibold">{i.label}</div>
                  <div className="text-[13.5px] text-ink-3">
                    {i.kind === "revision" ? "Revision queued" : i.kind === "signature" ? "Signatures queued" : "Queued"} {relTime(i.createdAt)}
                    {i.lastError && i.status === "failed" ? ` · ${i.lastError}` : ""}
                  </div>
                </div>
                <SyncBadge state={itemState(i)} />
              </li>
            ))}
            {mine.map((d) => {
              const t = findTemplate(d.templateId);
              if (!t) return null;
              const p = progress(t, d.values, d.signatures);
              return (
                <li key={d.id}>
                  <Link href={`/forms/fill/?d=${d.id}`} className="flex min-h-[68px] items-center gap-3 py-3">
                    <span className="tnum flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink/[0.05] font-mono text-[12px] font-semibold text-ink-2">{Math.round(p.ratio * 100)}%</span>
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

      <section aria-labelledby="sent">
        <h2 id="sent" className="label-mono pb-2">
          Submitted
        </h2>
        {sent === null ? (
          <div className="space-y-3 border-y border-hair py-5">
            <div className="skeleton h-4 w-2/3" />
            <div className="skeleton h-4 w-1/2" />
          </div>
        ) : sent.length === 0 ? (
          <Empty icon="forms" title="Nothing submitted yet">
            Forms you submit land here once the office has them.
          </Empty>
        ) : (
          <ul className="divide-y divide-hair border-y border-hair">
            {sent.slice(0, 80).map((s) => {
              const t = findTemplate(s.templateId);
              return (
                <li key={s.id}>
                  <Link href={`/forms/view/?id=${s.id}`} className="flex min-h-[68px] items-center gap-3 py-3" data-testid="sent-row">
                    <Icon name={t?.icon ?? "forms"} size={22} className="shrink-0 text-ink-3" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[16px] font-semibold">{t?.name}</div>
                      <div className="truncate text-[13.5px] text-ink-3">
                        <span className="tnum">
                          {s.context.project.number} · {fmtDate(s.formDate)}
                        </span>
                        {t && summarize(t, s.values, lookups) ? ` · ${summarize(t, s.values, lookups)}` : ""}
                      </div>
                    </div>
                    {s.status === "needs_signatures" ? <Pill tone="warn">{t && awaitingApprovalOnly(t, s.signatures, s.values) ? "Awaiting approval" : "Needs signatures"}</Pill> : s.version > 1 ? <Pill>v{s.version}</Pill> : null}
                    <Icon name="chev-r" size={20} className="shrink-0 text-ink-4" />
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
