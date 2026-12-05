"use client";

import { useMemo, useState } from "react";
import { FilterRow, SearchInput, TextInput, TileGuard, errText, useConfirm } from "@/components/admin/kit";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { Button, Empty, FieldShell, PageHeader, Pill, Sheet, Switch, cx, fmtDate } from "@/components/ui";
import { useApp } from "@/lib/app/store";
import type { ToolboxTopic } from "@/lib/data/types";

export default function TopicsAdminPage() {
  return (
    <Screen title="Toolbox topics" back="/toolbox/" wide>
      <TileGuard tiles={["library_admin"]}>
        <TopicsAdmin />
      </TileGuard>
    </Screen>
  );
}

const blank = (): ToolboxTopic => ({ id: "", title: "", category: "General", summary: "", points: [""], active: true, updatedAt: new Date().toISOString() });

function TopicsAdmin() {
  const { dir, adapter, reloadDirectory, toast } = useApp();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"active" | "archived" | "all">("active");
  const [editing, setEditing] = useState<ToolboxTopic | null>(null);
  const confirm = useConfirm();
  const topics = dir?.topics ?? [];

  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return topics
      .filter((t) => (show === "all" ? true : show === "active" ? t.active : !t.active))
      .filter((t) => !n || `${t.title} ${t.category}`.toLowerCase().includes(n))
      .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
  }, [topics, q, show]);

  async function toggle(t: ToolboxTopic) {
    try {
      await adapter!.saveTopic({ ...t, active: !t.active, updatedAt: new Date().toISOString() });
      await reloadDirectory();
      toast(t.active ? "Topic archived" : "Topic restored", "ok");
    } catch (e) {
      toast(errText(e), "bad");
    }
  }

  function remove(t: ToolboxTopic) {
    confirm.ask("Delete topic?", <>“{t.title}” will be removed from the library. Toolbox talks already given keep their record of it. Archive it instead to keep it on file.</>, "Delete", async () => {
      try {
        await adapter!.deleteTopic(t.id);
        await reloadDirectory();
        toast("Topic deleted", "ok");
      } catch (e) {
        toast(errText(e), "bad");
      }
    });
  }

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Toolbox topics"
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing(blank())} data-testid="add-topic">
            Add topic
          </Button>
        }
      >
        The talks foremen pick from. Archived topics stop showing in the field but stay on old records.
      </PageHeader>
      <div className="space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search topics" label="Search topics" />
        <FilterRow
          value={show}
          onChange={(v) => setShow(v as typeof show)}
          label="Show"
          options={[
            { value: "active", label: `Active · ${topics.filter((t) => t.active).length}` },
            { value: "archived", label: `Archived · ${topics.filter((t) => !t.active).length}` },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      {list.length === 0 ? (
        <Empty icon="list" title="No topics here" />
      ) : (
        <ul className="mt-6 divide-y divide-hair border-y border-hair">
          {list.map((t) => (
            <li key={t.id} className="flex items-center gap-3 py-3.5">
              <button onClick={() => setEditing(t)} className="min-w-0 flex-1 text-left lg:grid lg:grid-cols-[160px_1fr_140px] lg:items-center lg:gap-6">
                <span className="label-mono block text-[10.5px] lg:text-[11px]">{t.category}</span>
                <span className={cx("mt-0.5 block truncate text-[16px] font-semibold lg:mt-0", !t.active && "text-ink-3")}>{t.title}</span>
                <span className="hidden text-[14px] text-ink-3 lg:block">
                  {t.points.length} points · {fmtDate(t.updatedAt)}
                </span>
              </button>
              {!t.active && <Pill>Archived</Pill>}
              <button onClick={() => toggle(t)} className="press flex h-11 w-11 items-center justify-center rounded-full text-ink-3 hover:bg-ink/[0.05] hover:text-ink" aria-label={t.active ? `Archive ${t.title}` : `Restore ${t.title}`} title={t.active ? "Archive" : "Restore"}>
                <Icon name={t.active ? "archive" : "refresh"} size={20} />
              </button>
              <button onClick={() => remove(t)} className="press flex h-11 w-11 items-center justify-center rounded-full text-ink-3 hover:bg-bad-wash hover:text-bad" aria-label={`Delete ${t.title}`} title="Delete">
                <Icon name="trash" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <TopicEditor topic={editing} categories={[...new Set(topics.map((t) => t.category))].sort()} onClose={() => setEditing(null)} />
      {confirm.node}
    </>
  );
}

function TopicEditor({ topic, categories, onClose }: { topic: ToolboxTopic | null; categories: string[]; onClose: () => void }) {
  const { adapter, reloadDirectory, toast } = useApp();
  const [d, setD] = useState<ToolboxTopic | null>(topic);
  const [prev, setPrev] = useState(topic);
  const [busy, setBusy] = useState(false);
  if (topic !== prev) {
    setPrev(topic);
    setD(topic ? structuredClone(topic) : null);
  }

  async function save() {
    if (!d || !adapter) return;
    const points = d.points.map((p) => p.trim()).filter(Boolean);
    if (!d.title.trim() || !d.summary.trim() || points.length === 0) {
      toast("Add a title, a summary and at least one key point", "bad");
      return;
    }
    setBusy(true);
    try {
      const id = d.id || `top-${d.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32)}-${Math.random().toString(36).slice(2, 6)}`;
      await adapter.saveTopic({ ...d, id, title: d.title.trim(), category: d.category.trim() || "General", summary: d.summary.trim(), points, updatedAt: new Date().toISOString() });
      await reloadDirectory();
      toast("Topic saved", "ok");
      onClose();
    } catch (e) {
      toast(errText(e), "bad");
    } finally {
      setBusy(false);
    }
  }

  const setPoint = (i: number, v: string) => d && setD({ ...d, points: d.points.map((p, j) => (j === i ? v : p)) });

  return (
    <Sheet
      open={!!topic}
      onClose={onClose}
      title={topic?.id ? "Edit topic" : "New topic"}
      wide
      footer={
        <Button variant="primary" size="lg" block onClick={save} loading={busy} data-testid="save-topic">
          Save topic
        </Button>
      }
    >
      {d && (
        <div className="space-y-5 pt-1">
          <TextInput label="Title" value={d.title} onChange={(title) => setD({ ...d, title })} required placeholder="e.g. Ladder setup" />
          <div>
            <TextInput label="Category" value={d.category} onChange={(category) => setD({ ...d, category })} placeholder="e.g. Fall protection" id="topic-category" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <button key={c} type="button" onClick={() => setD({ ...d, category: c })} className={cx("h-8 rounded-full px-3 text-[13px] font-medium", d.category === c ? "bg-ink text-white" : "bg-ink/[0.05] text-ink-2 hover:bg-ink/[0.08]")}>
                  {c}
                </button>
              ))}
            </div>
          </div>
          <FieldShell label="Summary" required htmlFor="topic-summary">
            <textarea id="topic-summary" className="field" rows={3} value={d.summary} onChange={(e) => setD({ ...d, summary: e.target.value })} placeholder="One or two sentences the presenter opens with" />
          </FieldShell>
          <div>
            <div className="mb-2 text-[15px] font-medium">
              Key points<span className="ml-1 text-accent-ink">*</span>
            </div>
            <ol className="space-y-2">
              {d.points.map((p, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="tnum w-6 shrink-0 pt-[15px] text-right font-mono text-[13px] text-ink-4">{i + 1}</span>
                  <textarea className="field min-h-[52px]!" rows={2} value={p} onChange={(e) => setPoint(i, e.target.value)} aria-label={`Key point ${i + 1}`} />
                  <button
                    type="button"
                    onClick={() => setD({ ...d, points: d.points.filter((_, j) => j !== i) })}
                    disabled={d.points.length === 1}
                    className="press mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-ink/[0.05] disabled:opacity-30"
                    aria-label={`Remove point ${i + 1}`}
                  >
                    <Icon name="minus" size={20} />
                  </button>
                </li>
              ))}
            </ol>
            <Button variant="ghost" icon="plus" className="mt-2 ml-6" onClick={() => setD({ ...d, points: [...d.points, ""] })}>
              Add point
            </Button>
          </div>
          <div className="flex min-h-[52px] items-center justify-between gap-4 border-t border-hair pt-4">
            <div>
              <div className="text-[15px] font-medium">Show in the field</div>
              <div className="text-[14px] text-ink-3">Turn off to archive.</div>
            </div>
            <Switch checked={d.active} onChange={(active) => setD({ ...d, active })} label="Show in the field" />
          </div>
        </div>
      )}
    </Sheet>
  );
}
