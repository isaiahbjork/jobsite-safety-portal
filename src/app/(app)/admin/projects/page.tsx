"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { FilterRow, SearchInput, TileGuard } from "@/components/admin/kit";
import { Icon } from "@/components/icons";
import { ProjectStatus, STATUS_LABEL } from "@/components/project-picker";
import { Screen } from "@/components/shell";
import { Empty, LinkButton, PageHeader, fmtDate } from "@/components/ui";
import { useApp } from "@/lib/app/store";
import type { ProjectStatus as Status } from "@/lib/data/types";

export default function ProjectsPage() {
  return (
    <Screen title="Projects" wide>
      <TileGuard tiles={["projects"]}>
        <Projects />
      </TileGuard>
    </Screen>
  );
}

const STATUSES: Status[] = ["active", "preconstruction", "on_hold", "closed"];

function Projects() {
  const { dir, employeeName } = useApp();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string>("open");
  const divisions = useMemo(() => new Map((dir?.divisions ?? []).map((d) => [d.id, d])), [dir]);
  const projects = dir?.projects ?? [];

  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return projects.filter(
      (p) =>
        (status === "all" || (status === "open" ? p.status !== "closed" : p.status === status)) &&
        (!n || `${p.number} ${p.name} ${p.client} ${p.address.city} ${p.address.line1}`.toLowerCase().includes(n)),
    );
  }, [projects, q, status]);

  const count = (s: string) => projects.filter((p) => (s === "open" ? p.status !== "closed" : p.status === s)).length;

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Projects"
        actions={
          <>
            <LinkButton href="/admin/divisions/" icon="map">
              Divisions
            </LinkButton>
            <LinkButton href="/admin/projects/edit/?new=1" variant="primary" icon="plus">
              New project
            </LinkButton>
          </>
        }
      >
        Jobs, their crews and who runs them. Closing a project stops new forms; its records stay searchable.
      </PageHeader>

      <div className="space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Number, name, client or city" label="Search projects" />
        <FilterRow
          value={status}
          onChange={setStatus}
          label="Status"
          options={[
            { value: "open", label: `Open · ${count("open")}` },
            ...STATUSES.map((s) => ({ value: s, label: `${STATUS_LABEL[s]} · ${count(s)}` })),
            { value: "all", label: "All" },
          ]}
        />
      </div>

      {list.length === 0 ? (
        <Empty icon="building" title="No projects match" />
      ) : (
        <>
          <div className="mt-6 hidden grid-cols-[80px_minmax(0,2.2fr)_110px_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_70px_110px] gap-4 border-b border-hair pb-2 xl:grid">
            {["No.", "Project", "Status", "Division", "PM", "Superintendent", "Crew", "Dates"].map((h) => (
              <div key={h} className="label-mono">
                {h}
              </div>
            ))}
          </div>
          <ul className="mt-4 divide-y divide-hair border-y border-hair xl:mt-0 xl:border-t-0">
            {list.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/admin/projects/edit/?id=${p.id}`}
                  className="flex min-h-[76px] items-center gap-3 py-3.5 hover:bg-ink/[0.015] xl:grid xl:grid-cols-[80px_minmax(0,2.2fr)_110px_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_70px_110px] xl:gap-4"
                  data-testid="project-row"
                >
                  <span className="hidden font-mono text-[13px] font-medium text-accent-ink xl:block">{p.number}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 xl:hidden">
                      <span className="font-mono text-[13px] font-medium text-accent-ink">{p.number}</span>
                      <ProjectStatus status={p.status} />
                    </span>
                    <span className="mt-0.5 block truncate text-[16px] font-semibold xl:mt-0">{p.name}</span>
                    <span className="block truncate text-[13.5px] text-ink-3">
                      <span className="xl:hidden">{divisions.get(p.divisionId)?.name} · </span>
                      {p.address.city}, {p.address.state}
                      <span className="xl:hidden"> · {p.personnelIds.length} crew</span>
                    </span>
                  </span>
                  <span className="hidden xl:block">
                    <ProjectStatus status={p.status} />
                  </span>
                  <span className="hidden truncate text-[14.5px] text-ink-2 xl:block">{divisions.get(p.divisionId)?.name}</span>
                  <span className="hidden truncate text-[14.5px] text-ink-2 xl:block">{p.pmId ? employeeName(p.pmId) : "—"}</span>
                  <span className="hidden truncate text-[14.5px] text-ink-2 xl:block">{p.superintendentId ? employeeName(p.superintendentId) : "—"}</span>
                  <span className="tnum hidden text-[14.5px] text-ink-2 xl:block">{p.personnelIds.length}</span>
                  <span className="tnum hidden text-[13px] leading-tight text-ink-3 xl:block">
                    {fmtDate(p.startDate, { month: "short", year: "numeric" })}
                    <br />
                    {p.endDate ? `→ ${fmtDate(p.endDate, { month: "short", year: "numeric" })}` : "→ open"}
                  </span>
                  <Icon name="chev-r" size={18} className="shrink-0 text-ink-4 xl:hidden" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
