"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { FormSection, SelectInput, TextInput, TileGuard, errText } from "@/components/admin/kit";
import { MultiPick } from "@/components/admin/multi-pick";
import { Icon } from "@/components/icons";
import { STATUS_LABEL } from "@/components/project-picker";
import { Screen } from "@/components/shell";
import { Button, Empty, Segmented } from "@/components/ui";
import { ROLE_LABEL, hasRole, primaryRole } from "@/lib/access";
import { useApp } from "@/lib/app/store";
import type { Project, ProjectStatus } from "@/lib/data/types";

export default function ProjectEditPage() {
  return (
    <Suspense fallback={null}>
      <Editor />
    </Suspense>
  );
}

function blank(divisionId: string): Project {
  return {
    id: "",
    number: "",
    name: "",
    client: "",
    address: { line1: "", city: "", state: "CO", zip: "" },
    gps: { lat: 0, lng: 0 },
    divisionId,
    pmId: null,
    superintendentId: null,
    personnelIds: [],
    startDate: new Date().toISOString().slice(0, 10),
    endDate: null,
    status: "preconstruction",
    nearestHospital: "",
    musterPoint: "",
  };
}

function Editor() {
  const params = useSearchParams();
  const id = params.get("id");
  const { dir } = useApp();
  const existing = id ? dir?.projects.find((p) => p.id === id) : null;
  const title = existing ? existing.name : "New project";
  return (
    <Screen title={id ? "Edit project" : "New project"} back="/admin/projects/" wide>
      <TileGuard tiles={["projects"]}>
        {id && !existing ? (
          <Empty icon="building" title="Project not found" />
        ) : (
          <ProjectForm key={id ?? "new"} initial={existing ? structuredClone(existing) : blank(dir?.divisions[0]?.id ?? "")} title={title} />
        )}
      </TileGuard>
    </Screen>
  );
}

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

function ProjectForm({ initial, title }: { initial: Project; title: string }) {
  const { dir, adapter, reloadDirectory, toast } = useApp();
  const router = useRouter();
  const [p, setP] = useState<Project>(initial);
  const [lat, setLat] = useState(initial.id ? String(initial.gps.lat) : "");
  const [lng, setLng] = useState(initial.id ? String(initial.gps.lng) : "");
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const isNew = !initial.id;

  const employees = useMemo(() => (dir?.employees ?? []).filter((e) => e.active || p.personnelIds.includes(e.id)), [dir, p.personnelIds]);
  const pms = employees.filter((e) => hasRole(e, "project_manager", "division_manager", "admin"));
  const supers = employees.filter((e) => hasRole(e, "superintendent", "foreman"));
  const people = employees.map((e) => ({ id: e.id, label: `${e.firstName} ${e.lastName}`, meta: e.title === ROLE_LABEL[primaryRole(e)] ? e.title : `${e.title} · ${ROLE_LABEL[primaryRole(e)]}` }));

  const set = <K extends keyof Project>(k: K, v: Project[K]) => setP((x) => ({ ...x, [k]: v }));
  const setAddr = (k: keyof Project["address"], v: string) => setP((x) => ({ ...x, address: { ...x.address, [k]: v } }));

  function locate() {
    if (!("geolocation" in navigator)) return toast("This device can’t share its location", "bad");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setLocating(false);
        toast(`Location set, accurate to ${Math.round(pos.coords.accuracy)} m`, "ok");
      },
      () => {
        setLocating(false);
        toast("Couldn’t get a location. Check location permission.", "bad");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function save() {
    if (!adapter) return;
    const la = num(lat);
    const lo = num(lng);
    const missing = [!p.number.trim() && "number", !p.name.trim() && "name", !p.address.line1.trim() && "street", !p.address.city.trim() && "city", !p.divisionId && "division"].filter(Boolean);
    if (missing.length) return toast(`Add the project ${missing.join(", ")}`, "bad");
    if (Number.isNaN(la) || Number.isNaN(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return toast("Enter a valid GPS latitude and longitude", "bad");
    if (p.endDate && p.endDate < p.startDate) return toast("End date is before the start date", "bad");
    const dupe = dir?.projects.find((x) => x.number === p.number.trim() && x.id !== p.id);
    if (dupe) return toast(`${dupe.number} is already ${dupe.name}`, "bad");
    setBusy(true);
    try {
      const id = p.id || `prj-${p.number.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      await adapter.saveProject({ ...p, id, number: p.number.trim(), name: p.name.trim(), gps: { lat: la, lng: lo } });
      await reloadDirectory();
      toast(isNew ? "Project created" : "Project saved", "ok");
      router.push("/admin/projects/");
    } catch (e) {
      toast(errText(e), "bad");
      setBusy(false);
    }
  }

  const hasGps = !Number.isNaN(num(lat)) && !Number.isNaN(num(lng)) && (num(lat) !== 0 || num(lng) !== 0);

  return (
    <>
      <header className="flex flex-col gap-1 pt-2 pb-6 lg:pb-8">
        <div className="label-mono">{isNew ? "New project" : `Project ${initial.number}`}</div>
        <h1 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.025em] lg:text-[32px]">{p.name || title}</h1>
      </header>

      <FormSection title="Project" description="How it shows in the project dropdown on every form.">
        <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
          <TextInput label="Number" value={p.number} onChange={(v) => set("number", v)} required mono placeholder="26-031" />
          <TextInput label="Name" value={p.name} onChange={(v) => set("name", v)} required placeholder="e.g. Riverside Medical Office Building" />
        </div>
        <TextInput label="Client" value={p.client} onChange={(v) => set("client", v)} />
        <SelectInput label="Division" value={p.divisionId} onChange={(v) => set("divisionId", v)} required options={(dir?.divisions ?? []).map((d) => ({ value: d.id, label: `${d.code} · ${d.name}` }))} />
      </FormSection>

      <FormSection title="Status and dates" description="Closed projects stop taking new forms. Their records are kept and stay searchable.">
        <div>
          <div className="mb-2 text-[15px] font-medium">Status</div>
          <Segmented<ProjectStatus>
            name="Status"
            value={p.status}
            onChange={(v) => set("status", v)}
            columns={4}
            size="md"
            options={(["preconstruction", "active", "on_hold", "closed"] as ProjectStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          />
          {p.status === "closed" && initial.status !== "closed" && (
            <p className="mt-3 flex items-start gap-2 text-[14px] leading-snug text-warn">
              <Icon name="archive" size={18} className="mt-px shrink-0" />
              Closing keeps every record for this project. Crews just can’t start new forms on it.
            </p>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label="Start date" type="date" value={p.startDate} onChange={(v) => set("startDate", v)} />
          <TextInput label="End date" type="date" value={p.endDate ?? ""} onChange={(v) => set("endDate", v || null)} help="Leave empty if open-ended." />
        </div>
      </FormSection>

      <FormSection title="Location" description="GPS is the fallback location on forms when a phone has no fix, and drives the weather lookup.">
        <TextInput label="Street address" value={p.address.line1} onChange={(v) => setAddr("line1", v)} required autoComplete="off" />
        <div className="grid grid-cols-[1fr_80px_110px] gap-3">
          <TextInput label="City" value={p.address.city} onChange={(v) => setAddr("city", v)} required />
          <TextInput label="State" value={p.address.state} onChange={(v) => setAddr("state", v.toUpperCase().slice(0, 2))} />
          <TextInput label="ZIP" value={p.address.zip} onChange={(v) => setAddr("zip", v)} inputMode="numeric" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextInput label="Latitude" value={lat} onChange={setLat} inputMode="decimal" mono required placeholder="39.7105" />
          <TextInput label="Longitude" value={lng} onChange={setLng} inputMode="decimal" mono required placeholder="-104.8132" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon="pin" onClick={locate} loading={locating}>
            Use my location
          </Button>
          {hasGps && (
            <a
              href={`https://maps.apple.com/?ll=${lat},${lng}&q=${encodeURIComponent(p.name || "Jobsite")}`}
              target="_blank"
              rel="noreferrer"
              className="press inline-flex h-12 items-center gap-2 rounded-[12px] px-4 text-[16px] font-semibold text-ink-2 hover:bg-ink/[0.05]"
            >
              <Icon name="external" size={18} /> Check on a map
            </a>
          )}
        </div>
      </FormSection>

      <FormSection title="People" description="Assigned people see the project in their dropdown and its records. Personnel prefill crew lists on forms.">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectInput
            label="Project manager"
            value={p.pmId ?? ""}
            onChange={(v) => set("pmId", v || null)}
            options={[{ value: "", label: "None" }, ...pms.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}` }))]}
          />
          <SelectInput
            label="Superintendent"
            value={p.superintendentId ?? ""}
            onChange={(v) => set("superintendentId", v || null)}
            options={[{ value: "", label: "None" }, ...supers.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName} · ${e.title}` }))]}
          />
        </div>
        <div>
          <div className="mb-2 text-[15px] font-medium">
            Personnel <span className="font-normal text-ink-3">· {p.personnelIds.length}</span>
          </div>
          <MultiPick items={people} value={p.personnelIds} onChange={(v) => set("personnelIds", v)} label="Personnel" placeholder="Search by name or trade" emptyText="No one assigned yet" />
        </div>
      </FormSection>

      <FormSection title="Emergency" description="Printed on orientation and incident forms.">
        <TextInput label="Nearest hospital" value={p.nearestHospital ?? ""} onChange={(v) => set("nearestHospital", v)} placeholder="Name, address and distance" />
        <TextInput label="Muster point" value={p.musterPoint ?? ""} onChange={(v) => set("musterPoint", v)} placeholder="Where the crew gathers in an evacuation" />
      </FormSection>

      <div className="sticky bottom-[calc(var(--nav-h)+var(--safe-bottom))] z-10 -mx-5 flex justify-end gap-2 border-t border-hair bg-paper/92 px-5 py-3 backdrop-blur lg:bottom-0 lg:mx-0 lg:px-0">
        <Button onClick={() => router.push("/admin/projects/")}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={busy} className="min-w-[160px]" data-testid="save-project">
          {isNew ? "Create project" : "Save project"}
        </Button>
      </div>
    </>
  );
}
