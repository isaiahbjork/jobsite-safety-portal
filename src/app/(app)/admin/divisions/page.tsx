"use client";

import { useMemo, useState } from "react";
import { Avatar, SelectInput, TextInput, TileGuard, errText, useConfirm } from "@/components/admin/kit";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { Button, PageHeader, Sheet } from "@/components/ui";
import { hasRole } from "@/lib/access";
import { useApp } from "@/lib/app/store";
import type { Division } from "@/lib/data/types";

export default function DivisionsPage() {
  return (
    <Screen title="Divisions" wide>
      <TileGuard tiles={["projects"]}>
        <Divisions />
      </TileGuard>
    </Screen>
  );
}

function Divisions() {
  const { dir, adapter, reloadDirectory, toast, employeeName } = useApp();
  const [editing, setEditing] = useState<Division | null>(null);
  const confirm = useConfirm();
  const divisions = dir?.divisions ?? [];

  const stats = useMemo(() => {
    const m = new Map<string, { projects: number; active: number; people: number }>();
    for (const d of divisions) m.set(d.id, { projects: 0, active: 0, people: 0 });
    for (const p of dir?.projects ?? []) {
      const s = m.get(p.divisionId);
      if (!s) continue;
      s.projects++;
      if (p.status === "active") s.active++;
    }
    for (const e of dir?.employees ?? []) {
      const s = e.divisionId && e.active ? m.get(e.divisionId) : undefined;
      if (s) s.people++;
    }
    return m;
  }, [divisions, dir]);

  async function remove(d: Division) {
    confirm.ask("Delete division?", <>Delete {d.name}? Projects must be moved to another division first.</>, "Delete", async () => {
      try {
        await adapter!.deleteDivision(d.id);
        await reloadDirectory();
        toast(`${d.name} deleted`, "ok");
      } catch (e) {
        toast(errText(e), "bad");
      }
    });
  }

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Divisions"
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing({ id: "", code: "", name: "", managerId: null })} data-testid="add-division">
            Add division
          </Button>
        }
      >
        Divisions group projects for reporting. Division managers see every project in theirs.
      </PageHeader>

      <div className="hidden grid-cols-[90px_1.4fr_1.2fr_110px_110px_100px] gap-4 border-b border-hair pb-2 lg:grid">
        {["Code", "Division", "Manager", "Projects", "People", ""].map((h) => (
          <div key={h} className="label-mono">
            {h}
          </div>
        ))}
      </div>
      <ul className="divide-y divide-hair border-b border-hair">
        {divisions.map((d) => {
          const s = stats.get(d.id)!;
          return (
            <li key={d.id} className="flex items-center gap-3 py-4 lg:grid lg:grid-cols-[90px_1.4fr_1.2fr_110px_110px_100px] lg:gap-4">
              <span className="w-12 shrink-0 font-mono text-[13px] font-medium text-accent-ink lg:w-auto">{d.code}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[16px] font-semibold">{d.name}</div>
                <div className="text-[13.5px] text-ink-3 lg:hidden">
                  {d.managerId ? employeeName(d.managerId) : "No manager"} · {s.active} active of {s.projects} projects
                </div>
              </div>
              <div className="hidden truncate text-[15px] text-ink-2 lg:block">{d.managerId ? employeeName(d.managerId) : <span className="text-ink-4">None</span>}</div>
              <div className="tnum hidden text-[15px] text-ink-2 lg:block">
                {s.active} <span className="text-ink-4">/ {s.projects}</span>
              </div>
              <div className="tnum hidden text-[15px] text-ink-2 lg:block">{s.people}</div>
              <div className="flex shrink-0 justify-end gap-1">
                <button
                  onClick={() => setEditing(d)}
                  className="press flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-ink/[0.05]"
                  aria-label={`Edit ${d.name}`}
                >
                  <Icon name="edit" size={20} />
                </button>
                <button
                  onClick={() => remove(d)}
                  className="press flex h-11 w-11 items-center justify-center rounded-full text-ink-3 hover:bg-bad-wash hover:text-bad"
                  aria-label={`Delete ${d.name}`}
                >
                  <Icon name="trash" size={20} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <DivisionSheet division={editing} onClose={() => setEditing(null)} />
      {confirm.node}
    </>
  );
}

function DivisionSheet({ division, onClose }: { division: Division | null; onClose: () => void }) {
  const { dir, adapter, reloadDirectory, toast } = useApp();
  const [draft, setDraft] = useState<Division | null>(division);
  const [busy, setBusy] = useState(false);
  const [prev, setPrev] = useState(division);
  if (division !== prev) {
    setPrev(division);
    setDraft(division);
  }
  const managers = (dir?.employees ?? []).filter((e) => e.active && hasRole(e, "division_manager", "project_manager", "admin"));

  async function save() {
    if (!draft || !adapter) return;
    if (!draft.code.trim() || !draft.name.trim()) {
      toast("Add a code and a name", "bad");
      return;
    }
    setBusy(true);
    try {
      const id = draft.id || `div-${draft.code.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      await adapter.saveDivision({ ...draft, id, code: draft.code.trim().toUpperCase(), name: draft.name.trim() });
      await reloadDirectory();
      toast("Division saved", "ok");
      onClose();
    } catch (e) {
      toast(errText(e), "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={!!division}
      onClose={onClose}
      title={division?.id ? "Edit division" : "New division"}
      footer={
        <Button variant="primary" size="lg" block onClick={save} loading={busy}>
          Save division
        </Button>
      }
    >
      {draft && (
        <div className="space-y-5 pt-1">
          <TextInput label="Code" value={draft.code} onChange={(code) => setDraft({ ...draft, code })} required placeholder="e.g. TI" mono />
          <TextInput label="Name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} required placeholder="e.g. Tenant Improvements" />
          <SelectInput
            label="Division manager"
            value={draft.managerId ?? ""}
            onChange={(v) => setDraft({ ...draft, managerId: v || null })}
            options={[{ value: "", label: "No manager" }, ...managers.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName} · ${e.title}` }))]}
          />
          {draft.managerId && (
            <div className="flex items-center gap-3 text-[14px] text-ink-3">
              {(() => {
                const m = dir?.employees.find((e) => e.id === draft.managerId);
                return m ? <Avatar first={m.firstName} last={m.lastName} /> : null;
              })()}
              Sees every project and record in this division.
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
