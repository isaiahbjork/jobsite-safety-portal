"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Avatar, SearchInput, SelectInput, Tabs, TextInput, TileGuard, errText } from "@/components/admin/kit";
import { MultiPick } from "@/components/admin/multi-pick";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { Button, Checkbox, Chips, Empty, PageHeader, Pill, Sheet, Switch, cx } from "@/components/ui";
import { DEFAULT_ROLE_TILES, ROLE_LABEL, TILE_LABEL, primaryRole, tilesFor, type RoleTileMatrix } from "@/lib/access";
import { useApp } from "@/lib/app/store";
import { ROLES, TILES, type Employee, type Role, type Tile } from "@/lib/data/types";

export default function PeoplePage() {
  return (
    <Suspense fallback={null}>
      <Screen title="People & access" wide>
        <TileGuard tiles={["people"]}>
          <People />
        </TileGuard>
      </Screen>
    </Suspense>
  );
}

function People() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") === "roles" ? "roles" : "people";
  const { dir } = useApp();
  return (
    <>
      <PageHeader eyebrow="Admin" title="People & access">
        Everyone’s roles, the tiles each role opens, and extra project or division access for individuals.
      </PageHeader>
      <Tabs
        label="Sections"
        value={tab}
        onChange={(v) => router.replace(v === "roles" ? "/admin/people/?tab=roles" : "/admin/people/")}
        options={[
          { value: "people", label: "People", count: dir?.employees.length },
          { value: "roles", label: "Role access" },
        ]}
      />
      {tab === "people" ? <PeopleList /> : <RoleMatrix />}
    </>
  );
}

/* ---------------- people ---------------- */

function newEmployee(): Employee {
  return {
    id: "",
    employeeNumber: "",
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    title: "",
    trade: "",
    roles: ["employee"],
    divisionId: null,
    active: true,
    hiredOn: new Date().toISOString().slice(0, 10),
    access: { extraTiles: [], removedTiles: [], projectIds: [], divisionIds: [] },
  };
}

function PeopleList() {
  const { dir } = useApp();
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [division, setDivision] = useState("");
  const [inactive, setInactive] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const divisions = useMemo(() => new Map((dir?.divisions ?? []).map((d) => [d.id, d])), [dir]);

  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (dir?.employees ?? []).filter(
      (e) =>
        (inactive || e.active) &&
        (!role || e.roles.includes(role as Role)) &&
        (!division || e.divisionId === division) &&
        (!n || `${e.firstName} ${e.lastName} ${e.email} ${e.employeeNumber} ${e.title} ${e.trade ?? ""}`.toLowerCase().includes(n)),
    );
  }, [dir, q, role, division, inactive]);

  return (
    <div className="pt-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Name, email, number or trade" label="Search people" />
        <div className="grid grid-cols-2 gap-2 lg:flex">
          <select className="field lg:w-[200px]" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by role">
            <option value="">All roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <select className="field lg:w-[220px]" value={division} onChange={(e) => setDivision(e.target.value)} aria-label="Filter by division">
            <option value="">All divisions</option>
            {dir?.divisions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <Button variant="primary" icon="plus" onClick={() => setEditing(newEmployee())} className="lg:ml-2" data-testid="add-person">
          Add person
        </Button>
      </div>
      <label className="mt-3 flex min-h-[44px] items-center gap-3 text-[14.5px] text-ink-2">
        <Switch checked={inactive} onChange={setInactive} label="Show turned-off accounts" />
        Show turned-off accounts
      </label>

      {list.length === 0 ? (
        <Empty icon="people" title="No one matches" />
      ) : (
        <>
          <div className="mt-4 hidden grid-cols-[minmax(0,2fr)_100px_minmax(0,2fr)_minmax(0,1.3fr)_90px] gap-5 border-b border-hair pb-2 lg:grid">
            {["Name", "Number", "Roles", "Division", "Status"].map((h) => (
              <div key={h} className="label-mono">
                {h}
              </div>
            ))}
          </div>
          <ul className="mt-2 divide-y divide-hair border-b border-hair lg:mt-0">
            {list.map((e) => {
              const extra = e.access.extraTiles.length + e.access.removedTiles.length + e.access.projectIds.length + e.access.divisionIds.length;
              return (
                <li key={e.id}>
                  <button
                    onClick={() => setEditing(structuredClone(e))}
                    className="flex min-h-[68px] w-full items-center gap-3 py-3 text-left hover:bg-ink/[0.015] lg:grid lg:grid-cols-[minmax(0,2fr)_100px_minmax(0,2fr)_minmax(0,1.3fr)_90px] lg:gap-5"
                    data-testid="person-row"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar first={e.firstName} last={e.lastName} muted={!e.active} />
                      <span className="min-w-0">
                        <span className={cx("block truncate text-[15.5px] font-semibold", !e.active && "text-ink-3")}>
                          {e.firstName} {e.lastName}
                        </span>
                        <span className="block truncate text-[13.5px] text-ink-3">
                          {ROLE_LABEL[primaryRole(e)] !== e.title && <span className="lg:hidden">{ROLE_LABEL[primaryRole(e)]} · </span>}
                          {e.title}
                        </span>
                      </span>
                    </span>
                    <span className="hidden font-mono text-[13px] text-ink-2 lg:block">{e.employeeNumber}</span>
                    <span className="hidden flex-wrap gap-1 lg:flex">
                      {e.roles.map((r) => (
                        <Pill key={r} tone={r === "admin" ? "accent" : "neutral"}>
                          {ROLE_LABEL[r]}
                        </Pill>
                      ))}
                      {extra > 0 && (
                        <Pill tone="sky" icon="plus">
                          {extra} access
                        </Pill>
                      )}
                    </span>
                    <span className="hidden truncate text-[14.5px] text-ink-2 lg:block">{e.divisionId ? divisions.get(e.divisionId)?.name : "Company-wide"}</span>
                    <span className="shrink-0">{e.active ? <span className="hidden text-[14px] text-ok lg:inline">Active</span> : <Pill>Off</Pill>}</span>
                    <Icon name="chev-r" size={18} className="shrink-0 text-ink-4 lg:hidden" />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[13.5px] text-ink-4">
            {list.length} of {dir?.employees.length} people
          </p>
        </>
      )}
      <PersonEditor person={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function PersonEditor({ person, onClose }: { person: Employee | null; onClose: () => void }) {
  const { dir, adapter, reloadDirectory, toast, me } = useApp();
  const [d, setD] = useState<Employee | null>(person);
  const [prev, setPrev] = useState(person);
  const [busy, setBusy] = useState(false);
  if (person !== prev) {
    setPrev(person);
    setD(person);
  }
  const matrix = dir?.roleTiles ?? DEFAULT_ROLE_TILES;
  const roleTiles = useMemo(() => (d ? tilesFor({ ...d, access: { ...d.access, extraTiles: [], removedTiles: [] } }, matrix) : []), [d, matrix]);
  const effective = useMemo(() => (d ? tilesFor(d, matrix) : []), [d, matrix]);
  if (!d) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;

  const set = <K extends keyof Employee>(k: K, v: Employee[K]) => setD({ ...d, [k]: v });
  const setAccess = <K extends keyof Employee["access"]>(k: K, v: Employee["access"][K]) => setD({ ...d, access: { ...d.access, [k]: v } });
  const isNew = !d.id;
  const self = d.id === me?.id;

  function toggleTile(t: Tile) {
    if (!d) return;
    const fromRole = roleTiles.includes(t);
    const on = effective.includes(t);
    if (fromRole) setAccess("removedTiles", on ? [...d.access.removedTiles, t] : d.access.removedTiles.filter((x) => x !== t));
    else setAccess("extraTiles", on ? d.access.extraTiles.filter((x) => x !== t) : [...d.access.extraTiles, t]);
  }

  async function save() {
    if (!d || !adapter) return;
    if (!d.firstName.trim() || !d.lastName.trim() || !d.email.includes("@") || !d.employeeNumber.trim()) {
      toast("Fill in name, employee number and a valid email", "bad");
      return;
    }
    if (d.roles.length === 0) {
      toast("Give them at least one role", "bad");
      return;
    }
    if (self && (!d.active || !d.roles.includes("admin")) && me?.roles.includes("admin")) {
      toast("You can’t remove your own administrator access", "bad");
      return;
    }
    const email = d.email.trim().toLowerCase();
    const dupe = dir?.employees.find((e) => e.email === email && e.id !== d.id);
    if (dupe) {
      toast(`${dupe.firstName} ${dupe.lastName} already uses that email`, "bad");
      return;
    }
    setBusy(true);
    try {
      const id = d.id || `emp-${d.firstName}-${d.lastName}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-") + `-${Math.random().toString(36).slice(2, 5)}`;
      // Drop overrides that match the role defaults so the record stays clean.
      const access = {
        ...d.access,
        extraTiles: d.access.extraTiles.filter((t) => !roleTiles.includes(t)),
        removedTiles: d.access.removedTiles.filter((t) => roleTiles.includes(t)),
      };
      await adapter.saveEmployee({ ...d, id, email, firstName: d.firstName.trim(), lastName: d.lastName.trim(), access });
      await reloadDirectory();
      toast(isNew ? `${d.firstName} added` : "Saved", "ok");
      onClose();
    } catch (e) {
      toast(errText(e), "bad");
    } finally {
      setBusy(false);
    }
  }

  const projects = (dir?.projects ?? []).map((p) => ({ id: p.id, lead: p.number, label: p.name, meta: `${p.address.city} · ${p.status.replace("_", " ")}` }));

  return (
    <Sheet
      open={!!person}
      onClose={onClose}
      wide
      title={isNew ? "Add person" : `${d.firstName} ${d.lastName}`}
      footer={
        <div className="flex items-center gap-3">
          <p className="hidden flex-1 text-[13.5px] text-ink-3 lg:block">{isNew ? "They sign in with this email and set a password from the reset link." : "Changes apply the next time they open the app."}</p>
          <Button variant="primary" size="lg" onClick={save} loading={busy} className="flex-1 lg:flex-none" data-testid="save-person">
            {isNew ? "Add person" : "Save changes"}
          </Button>
        </div>
      }
    >
      <div className="space-y-8 pt-1">
        <section className="space-y-4">
          <h3 className="label-mono">Details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextInput label="First name" value={d.firstName} onChange={(v) => set("firstName", v)} required autoComplete="off" />
            <TextInput label="Last name" value={d.lastName} onChange={(v) => set("lastName", v)} required autoComplete="off" />
            <TextInput label="Employee number" value={d.employeeNumber} onChange={(v) => set("employeeNumber", v)} required mono placeholder="H-1234" />
            <TextInput label="Hire date" type="date" value={d.hiredOn} onChange={(v) => set("hiredOn", v)} />
            <TextInput label="Email" type="email" inputMode="email" value={d.email} onChange={(v) => set("email", v)} required autoComplete="off" />
            <TextInput label="Phone" type="tel" inputMode="tel" value={d.phone} onChange={(v) => set("phone", v)} />
            <TextInput label="Job title" value={d.title} onChange={(v) => set("title", v)} placeholder="e.g. Carpenter Foreman" />
            <TextInput label="Trade" value={d.trade ?? ""} onChange={(v) => set("trade", v)} placeholder="e.g. Carpentry" />
          </div>
          <SelectInput
            label="Home division"
            value={d.divisionId ?? ""}
            onChange={(v) => set("divisionId", v || null)}
            options={[{ value: "", label: "Company-wide (no division)" }, ...(dir?.divisions ?? []).map((x) => ({ value: x.id, label: x.name }))]}
          />
          <div className="flex min-h-[56px] items-center justify-between gap-4 border-y border-hair py-3">
            <div>
              <div className="text-[15px] font-medium">Account on</div>
              <div className="text-[14px] text-ink-3">Turned-off people can’t sign in. Their forms stay on record.</div>
            </div>
            <Switch checked={d.active} onChange={(v) => set("active", v)} label="Account on" />
          </div>
        </section>

        <section>
          <h3 className="label-mono mb-1">Roles</h3>
          <p className="mb-3 text-[14px] text-ink-3">A person can hold several. Tiles add up across roles.</p>
          <Chips label="Roles" value={d.roles} options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} onChange={(v) => set("roles", v as Role[])} />
        </section>

        <section>
          <h3 className="label-mono mb-1">Tools this person can open</h3>
          <p className="mb-2 text-[14px] text-ink-3">Defaults come from the roles. Tick or untick to override for this person only.</p>
          <ul className="divide-y divide-hair border-y border-hair">
            {TILES.map((t) => {
              const on = effective.includes(t);
              const fromRole = roleTiles.includes(t);
              const overridden = fromRole !== on;
              return (
                <li key={t} className="flex items-center gap-3">
                  <Checkbox checked={on} onChange={() => toggleTile(t)} label={TILE_LABEL[t]}>
                    <span className="flex-1 text-[15.5px]">{TILE_LABEL[t]}</span>
                  </Checkbox>
                  {overridden ? <Pill tone={on ? "sky" : "warn"}>{on ? "Added" : "Removed"}</Pill> : fromRole ? <span className="shrink-0 text-[13px] text-ink-4">From role</span> : null}
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h3 className="label-mono mb-1">Extra project access</h3>
          <p className="mb-3 text-[14px] text-ink-3">They already see projects they’re assigned to. Add others here, for example a PM covering a job.</p>
          <MultiPick items={projects} value={d.access.projectIds} onChange={(v) => setAccess("projectIds", v)} label="Projects" placeholder="Search projects" emptyText="No extra projects" maxHeight={240} />
        </section>

        <section className="pb-2">
          <h3 className="label-mono mb-1">Whole-division access</h3>
          <p className="mb-3 text-[14px] text-ink-3">Every project in these divisions, current and future.</p>
          <Chips label="Divisions" value={d.access.divisionIds} options={(dir?.divisions ?? []).map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => setAccess("divisionIds", v)} />
        </section>
      </div>
    </Sheet>
  );
}

/* ---------------- role x tile matrix ---------------- */

function RoleMatrix() {
  const { dir, adapter, reloadDirectory, toast } = useApp();
  const saved = dir?.roleTiles ?? DEFAULT_ROLE_TILES;
  const [m, setM] = useState<RoleTileMatrix>(() => structuredClone(saved));
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(m) !== JSON.stringify(saved);
  const counts = useMemo(() => {
    const c = new Map<Role, number>();
    for (const e of dir?.employees ?? []) if (e.active) for (const r of e.roles) c.set(r, (c.get(r) ?? 0) + 1);
    return c;
  }, [dir]);

  const toggle = (r: Role, t: Tile) => setM({ ...m, [r]: m[r].includes(t) ? m[r].filter((x) => x !== t) : [...m[r], t] });

  async function save() {
    if (!adapter) return;
    if (!m.admin.includes("people")) {
      toast("Administrators must keep People & access", "bad");
      return;
    }
    setBusy(true);
    try {
      await adapter.saveRoleTiles(m);
      await reloadDirectory();
      toast("Role access saved", "ok");
    } catch (e) {
      toast(errText(e), "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-5">
      <p className="max-w-[70ch] text-[15px] leading-relaxed text-ink-3">
        Which tiles each role opens. Project and record visibility still follows assignment and division, so a Superintendent with Records only sees their own jobs.
      </p>

      {/* Desktop: one grid */}
      <div className="scroll-thin mt-6 hidden overflow-x-auto lg:block">
        <table className="w-full table-fixed border-collapse text-left">
          <thead>
            <tr className="border-b border-hair">
              <th className="label-mono w-[190px] py-2 pr-4 align-bottom font-medium">Role</th>
              {TILES.map((t) => (
                <th key={t} className="label-mono px-1 py-2 text-center align-bottom text-[10px] leading-[1.35] font-medium">
                  {TILE_LABEL[t]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-hair">
            {ROLES.map((r) => (
              <tr key={r} className="hover:bg-ink/[0.015]">
                <td className="py-2 pr-4">
                  <div className="text-[15px] font-semibold">{ROLE_LABEL[r]}</div>
                  <div className="text-[12.5px] text-ink-3">{counts.get(r) ?? 0} {counts.get(r) === 1 ? "person" : "people"}</div>
                </td>
                {TILES.map((t) => {
                  const on = m[r].includes(t);
                  return (
                    <td key={t} className="px-1 text-center">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        aria-label={`${ROLE_LABEL[r]}: ${TILE_LABEL[t]}`}
                        onClick={() => toggle(r, t)}
                        className="press inline-flex h-11 w-11 items-center justify-center rounded-[10px] hover:bg-ink/[0.05]"
                      >
                        <span className={cx("flex h-[24px] w-[24px] items-center justify-center rounded-[7px]", on ? "bg-ink text-white" : "shadow-[inset_0_0_0_1.5px_var(--color-hair-2)]")}>
                          {on && <Icon name="check" size={16} strokeWidth={2.5} />}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phone: one block per role */}
      <div className="mt-4 divide-y divide-hair border-y border-hair lg:hidden">
        {ROLES.map((r) => (
          <section key={r} className="py-5">
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="text-[16.5px] font-semibold">{ROLE_LABEL[r]}</h3>
              <span className="text-[13px] text-ink-3">{counts.get(r) ?? 0} {counts.get(r) === 1 ? "person" : "people"}</span>
            </div>
            <Chips label={`${ROLE_LABEL[r]} tiles`} value={m[r]} options={TILES.map((t) => ({ value: t, label: TILE_LABEL[t] }))} onChange={(v) => setM({ ...m, [r]: v as Tile[] })} />
          </section>
        ))}
      </div>

      <div className="sticky bottom-[calc(var(--nav-h)+var(--safe-bottom))] z-10 -mx-5 mt-6 flex items-center justify-end gap-2 bg-paper px-5 py-3 backdrop-blur lg:bottom-0 lg:mx-0 lg:px-0">
        {dirty && <span className="mr-auto text-[14px] text-warn">Unsaved changes</span>}
        <Button onClick={() => setM(structuredClone(DEFAULT_ROLE_TILES))}>Reset to defaults</Button>
        <Button variant="primary" onClick={save} loading={busy} disabled={!dirty} data-testid="save-matrix">
          Save
        </Button>
      </div>
    </div>
  );
}
