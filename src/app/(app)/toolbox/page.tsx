"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { FilterRow, SearchInput, TileGuard } from "@/components/admin/kit";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { Button, Empty, LinkButton, PageHeader, Sheet, fmtDate } from "@/components/ui";
import { startDraft } from "@/lib/app/drafts";
import { useApp } from "@/lib/app/store";
import { drafts } from "@/lib/device/db";
import { findTemplate } from "@/lib/forms/templates";
import type { ToolboxTopic } from "@/lib/data/types";

export default function ToolboxPage() {
  return (
    <Screen title="Toolbox talks" wide>
      <TileGuard tiles={["toolbox", "library_admin"]}>
        <Toolbox />
      </TileGuard>
    </Screen>
  );
}

function Toolbox() {
  const { dir, tiles } = useApp();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [open, setOpen] = useState<ToolboxTopic | null>(null);

  const topics = useMemo(() => (dir?.topics ?? []).filter((t) => t.active).sort((a, b) => a.title.localeCompare(b.title)), [dir]);
  const categories = useMemo(() => [...new Set(topics.map((t) => t.category))].sort(), [topics]);
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return topics.filter(
      (t) => (cat === "all" || t.category === cat) && (!n || `${t.title} ${t.summary} ${t.category} ${t.points.join(" ")}`.toLowerCase().includes(n)),
    );
  }, [topics, q, cat]);

  return (
    <>
      <PageHeader
        eyebrow={`${topics.length} topics`}
        title="Toolbox talks"
        actions={
          tiles.includes("library_admin") ? (
            <LinkButton href="/admin/topics/" icon="edit" size="md">
              Edit topics
            </LinkButton>
          ) : undefined
        }
      >
        Pick a topic, read the key points to the crew, then collect sign-in on the phone.
      </PageHeader>

      <div className="space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search topics" label="Search topics" />
        <FilterRow value={cat} onChange={setCat} label="Category" options={[{ value: "all", label: "All" }, ...categories.map((c) => ({ value: c, label: c }))]} />
      </div>

      {list.length === 0 ? (
        <Empty icon="search" title="No topics match">
          Try another word or category.
        </Empty>
      ) : (
        <ul className="mt-6 divide-y divide-hair border-y border-hair lg:grid lg:grid-cols-2 lg:gap-x-12 lg:divide-y-0 lg:border-y-0">
          {list.map((t) => (
            <li key={t.id} className="lg:border-b lg:border-hair">
              <button onClick={() => setOpen(t)} className="group flex min-h-[76px] w-full items-center gap-4 py-4 text-left" data-testid="topic-row">
                <div className="min-w-0 flex-1">
                  <div className="label-mono text-[10.5px]">{t.category}</div>
                  <div className="mt-1 text-[16.5px] leading-snug font-semibold tracking-[-0.01em] group-hover:underline group-hover:decoration-hair-2 group-hover:underline-offset-4">
                    {t.title}
                  </div>
                  <div className="mt-1 line-clamp-2 text-[14.5px] leading-snug text-ink-3">{t.summary}</div>
                </div>
                <Icon name="chev-r" size={20} className="shrink-0 text-ink-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <TopicSheet topic={open} onClose={() => setOpen(null)} />
    </>
  );
}

function TopicSheet({ topic, onClose }: { topic: ToolboxTopic | null; onClose: () => void }) {
  const { project, me, dir, tiles } = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const canStart = tiles.includes("forms") && Boolean(me && findTemplate("toolbox-talk")?.roles?.some((r) => me.roles.includes(r)));

  async function start() {
    if (!topic || !project || !me || !dir) return;
    setBusy(true);
    const d = await startDraft("toolbox-talk", project, me, dir.employees);
    const next = { ...d, values: { ...d.values, topic: topic.id } };
    await drafts.put(next);
    router.push(`/forms/fill/?d=${d.id}`);
  }

  return (
    <Sheet
      open={!!topic}
      onClose={onClose}
      title={topic?.category}
      wide
      footer={
        canStart ? (
          <div>
            <Button variant="accent" size="xl" block icon="toolbox" onClick={start} loading={busy} disabled={!project} data-testid="start-talk">
              Start toolbox talk
            </Button>
            <p className="mt-2 text-center text-[13.5px] text-ink-3">
              {project ? (
                <>
                  On <span className="font-mono">{project.number}</span> {project.name}
                </>
              ) : (
                "You need an active project to run a talk."
              )}
            </p>
          </div>
        ) : undefined
      }
    >
      {topic && (
        <article className="pb-2">
          <h3 className="text-[24px] leading-[1.15] font-semibold tracking-[-0.02em]">{topic.title}</h3>
          <p className="mt-3 text-[17px] leading-relaxed text-ink-2">{topic.summary}</p>
          <h4 className="label-mono mt-7 mb-2">Key points to cover</h4>
          <ol className="divide-y divide-hair border-y border-hair">
            {topic.points.map((p, i) => (
              <li key={i} className="flex gap-4 py-3.5">
                <span className="tnum w-5 shrink-0 pt-px font-mono text-[14px] font-medium text-accent-ink">{i + 1}</span>
                <span className="text-[16.5px] leading-relaxed text-ink">{p}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-[13px] text-ink-4">Updated {fmtDate(topic.updatedAt, { month: "short", day: "numeric", year: "numeric" })}</p>
        </article>
      )}
    </Sheet>
  );
}
