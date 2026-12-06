// Generates a few months of submitted forms for the test company, deterministically,
// so the calendar, filters and revision history have something real to work with.

import { getTemplate } from "../forms/templates";
import { completionStatus, diffValues, invalidateSignatures, isApproval, slotApprovers, slotRequired, syncActions } from "../forms/engine";
import type { ChecklistAnswer } from "../forms/schema";
import type { CorrectiveAction, Employee, FormContext, FormValues, Project, Signature, Submission, SubmissionVersion } from "./types";
import { describeWeather } from "../weather-codes";

/* ---------- deterministic randomness ---------- */

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SeedOptions {
  today: Date;
  days?: number;
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* ---------- content pools ---------- */

const WORK: Record<string, string[]> = {
  "div-hc": [
    "Framed corridor walls L2 grid C–F; set door frames at exam rooms 204–211.",
    "Hung and screwed board on L1 east wing; fire-taped shaft walls at stair 2.",
    "Installed blocking for casework and grab bars, exam rooms 101–118.",
    "Set hollow metal frames L3; layout for nurse station millwork.",
    "Above-ceiling inspection walk with the inspector on L2; punch list started.",
    "Poured equipment pads for the MRI suite; stripped and cleaned forms.",
    "Hung lead-lined board at imaging rooms; QA with the physicist’s checklist.",
    "Framed soffits in the lobby; started ceiling grid L1 west.",
  ],
  "div-com": [
    "Erected steel bays 6–9; plumbed and bolted up columns on line D.",
    "Placed 92 CY slab-on-grade, pour 7; finished and started curing.",
    "Set 14 tilt panels on the north elevation; braced and grouted.",
    "Installed deck on roof area B; welded per the deck layout.",
    "Formed and poured grade beams on grid lines 1–4.",
    "Excavated and backfilled the storm line to MH-3; compaction tested.",
    "Set embeds and anchor bolts for the canopy columns.",
    "Detailed and caulked tilt panel joints on the east elevation.",
  ],
  "div-pub": [
    "Framed classroom walls in the addition, rooms 112–118.",
    "Poured footings at the apparatus bay; inspector signed off rebar before pour.",
    "Set trusses on the gym addition; sheathed and dried in half the roof.",
    "Installed exterior sheathing and WRB on the south elevation.",
    "Masonry crew laid CMU on the hose tower to 24 ft.",
    "Hung doors and hardware at the admin wing; started casework.",
    "Underground plumbing rough-in and inspection at the kitchen.",
  ],
  "div-ti": [
    "Tore out existing finishes in suite 400; haul-off of two 30-yard dumpsters.",
    "Framed operatories 1–6; top track and backing for dental chairs.",
    "Hung and taped walls in the dining room; level 4 finish at the bar wall.",
    "Installed ceiling grid in the kitchen; coordinated hood penetration with the mechanical sub.",
    "Set storefront frame and glass; caulked perimeter.",
    "Rough-in inspection for electrical and plumbing passed.",
  ],
};

const SUBS: Record<string, [string, string][]> = {
  "div-hc": [["Peak Mechanical", "HVAC"], ["Summit Electric", "Electrical"], ["Clearwater Plumbing", "Plumbing"], ["Alpine Fire Protection", "Fire sprinkler"]],
  "div-com": [["Mile High Steel Erectors", "Steel"], ["Summit Electric", "Electrical"], ["Ridgeline Earthworks", "Sitework"], ["Front Range Roofing", "Roofing"]],
  "div-pub": [["Granite Masonry", "Masonry"], ["Summit Electric", "Electrical"], ["Clearwater Plumbing", "Plumbing"], ["Timberline Truss", "Trusses"]],
  "div-ti": [["Peak Mechanical", "HVAC"], ["Bright Line Electric", "Electrical"], ["Fineline Painting", "Painting"], ["Cascade Glass", "Glazing"]],
};

const DELAY_NOTES: Record<string, string> = {
  weather: "Snow overnight; cleared the deck and stairs before starting. Lost the first two hours.",
  material: "Door frames for L2 short-shipped; supplier promised the balance Thursday.",
  inspection: "Rebar inspection moved to the afternoon; pour pushed to tomorrow.",
  rfi: "Waiting on RFI 041 response for the soffit detail at the lobby.",
  labor: "Two carpenters out sick; reassigned the crew to blocking.",
};

const JHA_TASKS: { task: string; steps: [string, string, string, string][] }[] = [
  {
    task: "Set steel joists, roof area B",
    steps: [
      ["Rig joist bundles", "Struck by load, pinch points", "Tag lines, qualified rigger, hands clear", "medium"],
      ["Land and spread joists", "Falls from height", "100% tie-off to beamers, controlled decking zone", "high"],
      ["Weld bridging", "Burns, fire, fumes", "Hot work permit, fire watch, FR clothing", "medium"],
    ],
  },
  {
    task: "Cut and core concrete for plumbing penetrations",
    steps: [
      ["Layout and scan slab", "Striking conduit or PT tendons", "GPR scan, mark out, no cuts outside layout", "high"],
      ["Core drill", "Silica dust, kickback", "Wet coring, side handle, respirator per Table 1", "medium"],
      ["Clean up slurry", "Slips", "Wet vac, cones around the work area", "low"],
    ],
  },
  {
    task: "Hang drywall on soffits from scaffold",
    steps: [
      ["Build rolling scaffold", "Collapse, falls", "Competent person builds and tags, locks on wheels", "medium"],
      ["Lift board to scaffold", "Strain, dropped board", "Two-person lift, board lift for ceilings", "medium"],
      ["Screw off board overhead", "Eye injury, falls", "Safety glasses, guardrails on scaffold", "low"],
    ],
  },
  {
    task: "Excavate for storm line to MH-3",
    steps: [
      ["Locate utilities", "Utility strike", "811 ticket, pothole within tolerance zone", "high"],
      ["Excavate trench", "Cave-in, struck by", "Trench box beyond 5 ft, spoil 2 ft back, spotter", "high"],
      ["Set pipe and backfill", "Caught between", "Stay clear of the bucket, ladder in the box", "medium"],
    ],
  },
];

const PTP_TASKS: [string, string, string][] = [
  ["Frame walls L2", "Nail gun, lifting", "Sequential trigger, two-person lifts"],
  ["Hang board", "Overhead lifting, dust", "Board lift, glasses, N95 when sanding"],
  ["Pour slab", "Chemical burns, strains", "Gloves and boots, rotate on the screed"],
  ["Set steel", "Falls, struck by", "Tie off, tag lines, exclusion zone"],
  ["Remove existing ceiling", "Falling debris, dust", "Barricade below, HEPA vac, eye protection"],
  ["Load out debris", "Back strain, sharp edges", "Carts, cut-resistant gloves"],
];

const NEAR_MISS: { category: string; description: string; potential: string; immediate: string; suggestion: string }[] = [
  {
    category: "fall",
    description: "A 2 ft level slid off the L3 deck edge where the toe board was missing and landed in the laydown area. Nobody below.",
    potential: "serious",
    immediate: "Reinstalled the toe board, barricaded below.",
    suggestion: "Add toe-board checks to the daily walk.",
  },
  {
    category: "vehicle",
    description: "Delivery truck backed toward the gate without a spotter while two laborers were walking in.",
    potential: "serious",
    immediate: "Stopped the truck, used a spotter for the rest of the delivery.",
    suggestion: "Mark a pedestrian lane at the gate; spotter required for all deliveries.",
  },
  {
    category: "electrical",
    description: "Damaged cord with exposed conductors found plugged into the temp panel on L1.",
    potential: "serious",
    immediate: "Unplugged and tagged out. Tested the GFCI, which tripped correctly.",
    suggestion: "Cord inspection at the Monday toolbox talk.",
  },
  {
    category: "struck",
    description: "A bundle of studs shifted on the forks while the telehandler was turning.",
    potential: "minor",
    immediate: "Set the load down, re-banded the bundle.",
    suggestion: "Band bundles before lifting, travel with the load low.",
  },
  {
    category: "caught",
    description: "Hand came close to the pinch point when the rebar bender’s guard was propped open.",
    potential: "serious",
    immediate: "Closed the guard and reminded the crew.",
    suggestion: "Lock the guard in place; add a sticker.",
  },
];

const INCIDENTS: Partial<FormValues>[] = [
  {
    incident_type: "injury",
    severity: "first_aid",
    description: "Laceration to the left hand while cutting a stud with a utility knife. Glove was off for the cut.",
    immediate: "First aid on site: cleaned and bandaged. Returned to work.",
    body_parts: ["hand"],
    root_cause: "unsafe_act",
    corrective: "Cut-resistant gloves required for knife work. Retraining on blade use.",
    recordable: false,
  },
  {
    incident_type: "property",
    severity: "first_aid",
    description: "Scissor lift contacted a sprinkler head in the corridor ceiling. Small leak, shut off at the zone valve.",
    immediate: "Zone valve closed, fire sprinkler sub called, area cleaned up.",
    root_cause: "unsafe_condition",
    corrective: "Spotter when lifts work under finished ceilings. Ceiling heights marked on the lift.",
    recordable: false,
  },
  {
    incident_type: "injury",
    severity: "medical",
    description: "Laborer slipped on ice on the trailer steps and twisted his right knee.",
    immediate: "Taken to occupational clinic for evaluation. Steps salted.",
    body_parts: ["knee"],
    root_cause: "unsafe_condition",
    corrective: "Ice melt bin at every trailer, checked first thing each morning.",
    recordable: true,
  },
];

/* ---------- inspection findings: what was seen, and the action written for it ---------- */

const FINDINGS: Record<string, [finding: string, action: string]> = {
  walkways: ["Drywall carts parked on the stair 2 landing", "Clear stair 2 landing; carts go in the laydown room"],
  material_storage: ["Board stack leaning at the slab edge, grid C", "Restack board flat, 6 ft back from the edge"],
  waste: ["Dumpster overfilled, debris on the drive", "Swap the dumpster; pick up the drive"],
  lighting: ["Stair 1 lights out between L2 and L3", "Re-lamp stair 1 temp lights"],
  signage: ["Hard hat sign missing at the east gate", "Post PPE and hard hat signs at the east gate"],
  edges: ["Mid-rail missing at grid C4, level 3", "Replace mid-rail at C4 and re-inspect the run"],
  holes: ["Floor opening at shaft 2 covered with loose ply", "Secure and mark the shaft 2 cover"],
  harness: ["Lanyard with a torn label in use on the deck", "Tag out the lanyard; check the crew's harnesses"],
  leading_edge: ["Leading-edge work without the written plan on site", "Post the leading-edge plan and brief the crew"],
  rescue: ["No rescue plan for the boom lift work", "Write the rescue plan for the lift and review it at huddle"],
  scaffold_tag: ["Scaffold at the north elevation has no tag", "Get the scaffold inspected and tagged before use"],
  planking: ["Gap in the planking on the third lift", "Plank the third lift fully; add toe boards"],
  ladder_condition: ["Step ladder with a cracked rail in use", "Remove the ladder from site and replace it"],
  ladder_setup: ["Extension ladder short of the landing at the roof", "Use the 32 ft ladder, tied off, 3 ft above the landing"],
  gfci: ["Cord plugged in without GFCI at the temp panel", "Add GFCI protection at temp panel TP-2"],
  cords: ["Cord run through standing water by the dock", "Reroute the cord overhead; replace the damaged length"],
  panels: ["Panel LP-1 door open, carts stored in front", "Close LP-1, keep 36 in clear"],
  overhead: ["Boom working near the overhead line, no spotter", "Mark the line; assign a spotter for boom work"],
  protective_system: ["Trench at the storm line over 5 ft, not boxed", "Set the trench box before anyone goes in"],
  spoil: ["Spoil pile right at the trench edge", "Pull the spoil back 2 ft from the edge"],
  egress: ["No ladder in the trench at MH-3", "Set a ladder within 25 ft of the work"],
  hard_hats: ["Two workers without hard hats at the loading dock", "Hard hat reminder at the huddle; spot-check the dock"],
  eyes: ["Cutting without eye protection at the saw station", "Glasses at the saw station; brief the crew"],
  hi_vis: ["Flagger without a vest at the gate", "Issue vests; keep spares at the gate"],
  hearing: ["No hearing protection near the chop saw", "Stock earplugs at the saw station"],
  extinguishers: ["Extinguisher at stair 2 overdue for inspection", "Replace the stair 2 extinguisher and tag it"],
  flammables: ["Gas cans stored by the trailer steps", "Move fuel to the flammables cabinet"],
  hot_work: ["Grinding on L2 without a hot work permit", "Stop and issue the hot work permit before resuming"],
  inspections: ["Telehandler daily check sheet not filled in", "Complete the daily checks before start of shift"],
  backup_alarms: ["Skid steer backup alarm not working", "Repair the backup alarm; spotter until fixed"],
  operators: ["Lift operator's card not on file", "Get the operator's card on file or swap operators"],
};

/* ---------- signatures ---------- */

function signature(slot: string, who: Employee | { id?: string; name: string; role: string }, at: Date, n = 0): Signature {
  const name = "firstName" in who ? `${who.firstName} ${who.lastName}` : who.name;
  const role = "firstName" in who ? who.title : who.role;
  return {
    id: `sig-${slot}-${at.getTime().toString(36)}-${n}`,
    slot,
    signerId: "firstName" in who ? who.id : who.id ?? null,
    signerName: name,
    signerRole: role,
    signedAt: at.toISOString(),
    strokes: [], // drawn from the name at render time for seeded records
    width: 480,
    height: 160,
    valid: true,
  };
}

/* ---------- generator ---------- */

export function generateRecords(employees: Employee[], projects: Project[], opts: SeedOptions) {
  const rnd = mulberry32(20261205);
  const pick = <T>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];
  const chance = (p: number) => rnd() < p;
  const emp = new Map(employees.map((e) => [e.id, e]));
  const name = (id: string) => {
    const e = emp.get(id);
    return e ? `${e.firstName} ${e.lastName}` : id;
  };
  const lookups = { employeeName: name, topicTitle: (id: string) => id };

  const submissions: Submission[] = [];
  const versions: SubmissionVersion[] = [];
  const days = opts.days ?? 124;
  const end = new Date(opts.today.getFullYear(), opts.today.getMonth(), opts.today.getDate());
  let seq = 0;

  const weatherFor = (d: Date): FormContext["weather"] => {
    const m = d.getMonth();
    const base = [32, 36, 45, 54, 63, 74, 84, 82, 73, 59, 45, 35][m];
    const tempF = Math.round(base + (rnd() - 0.5) * 18);
    const code = tempF < 34 && chance(0.25) ? pick([71, 73]) : chance(0.12) ? 61 : pick([0, 1, 1, 2, 2, 3]);
    return {
      tempF,
      code,
      description: describeWeather(code),
      windMph: Math.round(3 + rnd() * 14),
      humidity: Math.round(20 + rnd() * 50),
      observedAt: new Date(d.getTime() + 7 * 3600_000).toISOString(),
      source: "live",
    };
  };

  function make(
    project: Project,
    templateId: string,
    by: Employee,
    date: Date,
    hour: number,
    values: FormValues,
    signatures: (at: Date) => Signature[],
  ) {
    const t = getTemplate(templateId);
    const submitted = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, Math.floor(rnd() * 59), Math.floor(rnd() * 59));
    const started = new Date(submitted.getTime() - (t.minutes + rnd() * t.minutes) * 60_000);
    const sup = project.superintendentId ? emp.get(project.superintendentId) : undefined;
    const pm = project.pmId ? emp.get(project.pmId) : undefined;
    const id = `sub-${project.number}-${t.code.toLowerCase()}-${ymd(date)}-${(seq++).toString(36)}`;
    const sigs = signatures(new Date(submitted.getTime() - 60_000));
    const s: Submission = {
      id,
      idempotencyKey: `seed-${id}`,
      templateId,
      templateVersion: t.version,
      projectId: project.id,
      divisionId: project.divisionId,
      submittedBy: by.id,
      submittedByName: name(by.id),
      formDate: ymd(date),
      startedAt: started.toISOString(),
      submittedAt: submitted.toISOString(),
      values,
      signatures: sigs,
      attachments: [],
      context: {
        employee: { id: by.id, name: name(by.id), number: by.employeeNumber, title: by.title },
        project: {
          id: project.id,
          number: project.number,
          name: project.name,
          address: `${project.address.line1}, ${project.address.city}, ${project.address.state} ${project.address.zip}`,
          divisionId: project.divisionId,
          superintendent: sup ? name(sup.id) : "—",
          pm: pm ? name(pm.id) : "—",
        },
        startedAt: started.toISOString(),
        gps: t.context.gps
          ? {
              lat: +(project.gps.lat + (rnd() - 0.5) * 0.0012).toFixed(6),
              lng: +(project.gps.lng + (rnd() - 0.5) * 0.0012).toFixed(6),
              accuracyM: Math.round(4 + rnd() * 20),
              capturedAt: started.toISOString(),
              source: "device",
            }
          : null,
        weather: t.context.weather ? weatherFor(date) : null,
      },
      status: "complete",
      version: 1,
      revisedAt: null,
      revisedBy: null,
      revisedByName: null,
    };
    s.status = completionStatus(t, s.signatures, s.values);
    submissions.push(s);
    return s;
  }

  const crewOf = (p: Project) => p.personnelIds.map((id) => emp.get(id)!).filter((e) => e && e.roles.some((r) => r === "employee" || r === "foreman"));
  const foremenOf = (p: Project) => crewOf(p).filter((e) => e.roles.includes("foreman"));

  for (let i = days; i >= 1; i--) {
    const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
    const dow = date.getDay();
    if (dow === 0 || dow === 6) continue;
    const day = ymd(date);

    for (const p of projects) {
      if (p.startDate > day || (p.endDate && p.endDate < day) || p.status === "preconstruction") continue;
      if (p.status === "on_hold" && day > "2026-09-25") continue;
      const sup = p.superintendentId ? emp.get(p.superintendentId)! : undefined;
      const crew = crewOf(p);
      if (!crew.length) continue;
      const foremen = foremenOf(p);
      const lead = foremen.length ? pick(foremen) : sup ?? crew[0];
      const div = p.divisionId;

      // Daily Report, most weekdays
      if (chance(0.9)) {
        const by = sup && chance(0.7) ? sup : lead;
        const present = crew.filter(() => chance(0.88)).map((e) => e.id);
        const delayed = chance(div === "div-com" && date.getMonth() >= 10 ? 0.22 : 0.1);
        const cause = delayed ? pick(date.getMonth() >= 10 ? ["weather", "weather", "material", "inspection"] : ["material", "inspection", "rfi", "labor"]) : null;
        const subs = SUBS[div].filter(() => chance(0.45)).map(([company, trade], k) => ({
          _id: `r${k}`,
          company,
          trade,
          headcount: String(2 + Math.floor(rnd() * 7)),
          hours: "8",
        }));
        const values: FormValues = {
          report_date: ymd(date),
          crew: present.length ? present : [crew[0].id],
          crew_hours: pick([8, 8, 8, 8.5, 9, 10]),
          start_time: pick(["06:30", "07:00", "07:00", "06:00"]),
          subs,
          work_performed: pick(WORK[div]),
          areas: pick(["L1 east", "L2", "L3 north", "Roof area B", "Site / underground", "Core and shell", "Suite 400"]),
          deliveries: chance(0.4) ? pick(["Drywall, 4 carts", "Rebar for pour 8", "Joists and deck bundles", "Hollow metal frames", "Ready-mix, 92 CY"]) : "",
          equipment: chance(0.5)
            ? [{ _id: "q1", item: pick(["Telehandler", "Scissor lift", "Skid steer", "Boom lift", "Mini excavator"]), hours: String(2 + Math.floor(rnd() * 6)), status: "working" }]
            : [],
          had_delays: delayed,
          ...(delayed ? { delay_causes: [cause], delay_hours: pick([1, 2, 2, 3]), delay_notes: DELAY_NOTES[cause!] } : {}),
          toolbox_held: dow === 1,
          incidents: false,
          visitors: chance(0.15) ? pick(["City inspector (framing)", "Owner’s rep walk", "Architect site visit"]) : "",
          photos: [],
          files: [],
          notes: "",
        };
        make(p, "daily-report", by, date, 15 + Math.floor(rnd() * 2), values, (at) => [signature("submitter", by, at)]);
      }

      // Toolbox talk on Mondays
      if (dow === 1) {
        const topic = pick(["top-cold-stress", "top-ladders", "top-fall-anchors", "top-silica", "top-struck-by", "top-gfci", "top-housekeeping", "top-extinguishers", "top-scaffolds", "top-hazcom", "top-mental-health", "top-lifting"]);
        const attendees = crew.filter(() => chance(0.9)).map((e) => e.id);
        const presenter = lead;
        make(
          p,
          "toolbox-talk",
          presenter,
          date,
          7,
          { topic, duration: pick([10, 15, 15, 20]), language: pick(["en", "en", "both"]), discussion: chance(0.3) ? "Crew asked about the new ice-melt bins at the trailers." : "", attendees, photos: [] },
          (at) => [signature("presenter", presenter, at), ...attendees.map((id, k) => signature("crew", emp.get(id)!, new Date(at.getTime() + (k + 1) * 40_000), k))],
        );
      }

      // Site safety inspection, usually Wednesdays
      if (dow === 3 && sup && chance(0.85)) {
        const answers = (ids: string[]) =>
          Object.fromEntries(
            ids.map((id) => {
              const r = chance(0.07) ? "fail" : chance(0.08) ? "na" : "pass";
              return [id, (r === "fail" ? { r, note: "Corrected on the spot with the foreman." } : { r }) as ChecklistAnswer];
            }),
          );
        const t = getTemplate("site-inspection");
        const values: FormValues = { corrective: [], photos: [], notes: "" };
        for (const s of t.sections) for (const f of s.fields) if (f.type === "checklist") values[f.id] = answers(f.items.map((x) => x.id));
        // One corrective action per item at risk, linked to the item, with an owner and a due date.
        const failed = t.sections.flatMap((s) => s.fields).flatMap((f) =>
          f.type === "checklist" ? f.items.filter((it) => (values[f.id] as Record<string, ChecklistAnswer>)[it.id]?.r === "fail").map((it) => ({ key: `${f.id}.${it.id}`, label: it.label })) : [],
        );
        // The latest weekly inspection keeps its open actions whatever day of the week the data is seeded on.
        const recent = (end.getTime() - date.getTime()) / 86_400_000 < 8;
        values.corrective = failed.map((x, k) => {
          const fixedNow = chance(0.6);
          const due = new Date(date.getTime() + (fixedNow ? 0 : pick([1, 2, 3, 5])) * 86_400_000);
          const [fid, iid] = x.key.split(".");
          const [finding, action] = FINDINGS[iid] ?? [x.label, x.label];
          const note = fixedNow ? `${finding}. Corrected on the spot with the foreman.` : `${finding}.`;
          (values[fid] as Record<string, ChecklistAnswer>)[iid] = { r: "fail", note };
          return {
            _id: `c${k}`,
            _item: x.key,
            issue: action,
            owner: lead.id,
            due: `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}`,
            // Closed later through the action itself (see below), so the inspection still says "open".
            status: fixedNow ? "fixed" : "open",
            _closeLater: recent ? "" : "1",
          };
        });
        make(p, "site-inspection", sup, date, 10, values, (at) => [signature("inspector", sup, at)]);
      }

      // Pre-task plans
      if (chance(0.2) && foremen.length) {
        const f = pick(foremen);
        const rows = [pick(PTP_TASKS), pick(PTP_TASKS)].filter((r, k, a) => a.indexOf(r) === k).map(([task, hazards, controls], k) => ({ _id: `t${k}`, task, hazards, controls }));
        const crewIds = crew.filter(() => chance(0.6)).map((e) => e.id);
        const ids = crewIds.length ? crewIds : [f.id];
        make(
          p,
          "pre-task-plan",
          f,
          date,
          6,
          {
            tasks: rows,
            ppe: ["hard_hat", "glasses", "hi_vis", "gloves", "boots"],
            readiness: { trained: { r: "pass" }, tools: { r: "pass" }, permits: { r: chance(0.5) ? "pass" : "na" }, other_trades: { r: "pass" }, stop_work: { r: "pass" } },
            crew: ids,
          },
          (at) => [signature("lead", f, at), ...ids.map((id, k) => signature("crew", emp.get(id)!, new Date(at.getTime() + (k + 1) * 30_000), k))],
        );
      }

      // Job hazard analyses
      if (chance(0.06)) {
        const j = pick(JHA_TASKS);
        const jhaCrew = [lead.id, ...crew.filter((e) => e.id !== lead.id && chance(0.5)).map((e) => e.id)];
        make(
          p,
          "jha",
          lead,
          date,
          8,
          {
            task: j.task,
            location: pick(["Roof area B", "L2 east", "Site", "Gym addition"]),
            equipment: pick(["Telehandler, welders", "Core drill, wet vac", "Rolling scaffold, board lift", "Mini excavator, trench box"]),
            ppe: ["hard_hat", "glasses", "hi_vis", "gloves", "boots"],
            crew: jhaCrew,
            steps: j.steps.map(([step, hazards, controls, risk], k) => ({ _id: `s${k}`, step, hazards, controls, risk })),
            hazard_photos: [],
            permits: [j.task.includes("steel") ? "hot_work" : "none"],
          },
          // The supervisor's approval is added below, from the approver's own sign-in.
          (at) => [signature("preparer", lead, at), ...jhaCrew.filter((id) => id !== lead.id).map((id, k) => signature("crew", emp.get(id)!, new Date(at.getTime() + (k + 1) * 35_000), k + 1))],
        );
      }

      // Crane picks and hot work on structural jobs
      const structural = ["prj-25-097", "prj-26-011", "prj-25-133"].includes(p.id);
      if (structural && chance(0.06) && sup) {
        const load = pick([
          ["RTU-2 rooftop unit", 7600, 420, 11200],
          ["Steel joist bundle, roof B", 5400, 300, 9800],
          ["Precast stair flight", 8900, 450, 12400],
          ["Generator, 500 kW", 11800, 600, 14600],
        ] as const);
        make(
          p,
          "crane-lift",
          sup,
          date,
          7,
          {
            crane: pick(["Grove GMK5150L", "Liebherr LTM 1100", "Tadano GR-1000XL"]),
            crane_type: "mobile_hyd",
            operator: "Curt Lassiter (Rocky Mountain Crane)",
            operator_cert: `NCCCO ${Math.floor(10000 + rnd() * 89999)}`,
            signal: "Grant Ivers",
            load_desc: load[0],
            load_weight: load[1],
            rigging_weight: load[2],
            radius: pick([45, 55, 62, 70]),
            boom: pick([90, 110, 128]),
            chart_capacity: load[3],
            ground: "mats",
            power_lines: false,
            wind_limit: 20,
            precheck: { exclusion: { r: "pass" }, rigging_inspected: { r: "pass" }, taglines: { r: "pass" }, comms: { r: "pass" }, meeting: { r: "pass" } },
          },
          (at) => {
            const sigs = [
              signature("supervisor", sup, at),
              signature("operator", { name: "Curt Lassiter", role: "Crane operator" }, at, 1),
              signature("rigger", emp.get("emp-grant-ivers")!, at, 2),
            ];
            // Over 75 % of chart capacity is a critical lift: the PM signs off.
            const pm = p.pmId ? emp.get(p.pmId) : undefined;
            if ((load[1] + load[2]) / load[3] > 0.75 && pm) sigs.push(signature("pm", pm, at, 3));
            return sigs;
          },
        );
      }
      if ((structural || p.id === "prj-26-019") && chance(0.07)) {
        const f = foremen[0] ?? lead;
        make(
          p,
          "hot-work",
          f,
          date,
          9,
          {
            work_type: [pick(["welding", "cutting", "grinding", "brazing"])],
            location: pick(["Roof area B, grid 6–8", "Hose tower L2", "Kitchen hood chase", "Canopy columns"]),
            performed_by: pick(["Victor Salas", "Owen Reilly", "Bright Line Electric"]),
            company: "Halvard Construction",
            valid_from: "09:00",
            valid_to: "15:30",
            precautions: Object.fromEntries(["sprinklers", "combustibles", "floors", "extinguisher", "cylinders", "ventilation"].map((k) => [k, { r: "pass" }])),
            fire_watch: pick(["Hector Mena", "Jamal Price", "Nate Quinn"]),
            watch_minutes: "60",
            final_check: "16:35",
          },
          (at) => [signature("issuer", f, at), signature("worker", { name: "Owen Reilly", role: "Ironworker" }, at, 1), signature("watch", { name: "Hector Mena", role: "Laborer" }, at, 2)],
        );
      }
      if (["prj-25-121", "prj-26-019", "prj-24-156", "prj-25-088"].includes(p.id) && chance(0.04)) {
        const f = lead;
        make(
          p,
          "loto",
          f,
          date,
          8,
          {
            equipment: pick(["Panel LP-2A", "RTU-1 disconnect", "Water heater WH-1", "Exhaust fan EF-3"]),
            reason: pick(["Relocate circuits for new operatory", "Replace belts", "Disconnect ahead of tear-out", "Tie in new branch circuit"]),
            energy: ["electrical"],
            points: [{ _id: "i1", point: "Breaker 14/16", device: "Breaker lockout", lock: `L-${Math.floor(10 + rnd() * 80)}` }],
            notified: true,
            zero_energy: true,
            verify_method: "Meter test on all phases, tried the switch",
            authorized: [f.id],
            released_at: "14:20",
          },
          (at) => [signature("authorized", f, at)],
        );
      }

      // Orientations for new workers
      if (chance(0.05) && sup) {
        const people = [
          ["Andre Silva", "Summit Electric", "Electrician"],
          ["Kim Tran", "Peak Mechanical", "Pipefitter"],
          ["Josh Reed", "Halvard Construction", "Laborer"],
          ["Maria Gomez", "Granite Masonry", "Mason"],
          ["Tyler Shaw", "Front Range Roofing", "Roofer"],
          ["Sofia Ruiz", "Fineline Painting", "Painter"],
        ];
        const [wn, wc, wt] = pick(people);
        make(
          p,
          "orientation",
          sup,
          date,
          7,
          {
            worker_name: wn,
            worker_company: wc,
            worker_trade: wt,
            worker_phone: `(720) 555-${Math.floor(1000 + rnd() * 8999)}`,
            emergency_contact: "On file with employer",
            certs: chance(0.6) ? ["osha10"] : ["osha30", "first_aid"],
            topics: Object.fromEntries(["hazards", "exits", "first_aid", "ppe", "reporting", "stop_work", "fall", "sds", "access"].map((k) => [k, { r: "pass" }])),
          },
          (at) => [signature("worker", { name: wn, role: wt }, at), signature("given_by", sup, at, 1)],
        );
      }

      // Near misses and incidents
      if (chance(0.012)) {
        const by = pick(crew);
        const n = pick(NEAR_MISS);
        make(
          p,
          "near-miss",
          by,
          date,
          11,
          { occurred_at: `${day}T${pad(9 + Math.floor(rnd() * 5))}:${pad(Math.floor(rnd() * 59))}`, location: pick(["L3 deck edge", "Main gate", "L1 corridor", "Laydown yard"]), ...n, photos: [] },
          (at) => [signature("reporter", by, at)],
        );
      }
      if (chance(0.0045) && sup) {
        const by = sup;
        const inc = pick(INCIDENTS);
        const injured = pick(crew);
        make(
          p,
          "incident",
          by,
          date,
          13,
          {
            occurred_at: `${day}T${pad(8 + Math.floor(rnd() * 6))}:${pad(Math.floor(rnd() * 59))}`,
            location: pick(["Trailer steps", "L2 corridor", "Laydown yard"]),
            ...(inc.incident_type === "injury" ? { person_name: name(injured.id), person_company: "Halvard Construction", person_role: injured.title, treatment: inc.severity === "medical" ? "Concentra, Aurora" : "First aid on site" } : {}),
            ...inc,
            witnesses: [{ _id: "w1", name: name(pick(crew).id), phone: "", statement: "Saw it happen; helped with first aid." }],
            photos: [],
            files: [],
          },
          (at) => [signature("reporter", by, at)],
        );
      }
    }
  }

  // Revisions: a supervisor corrects a few daily reports and toolbox talks after the fact.
  const revisable = submissions.filter((s) => s.templateId === "daily-report" || s.templateId === "toolbox-talk");
  const recentCut = ymd(new Date(end.getTime() - 21 * 86400_000));
  for (const s of revisable) {
    if (!chance(0.045)) continue;
    const t = getTemplate(s.templateId);
    const project = projects.find((p) => p.id === s.projectId)!;
    const reviserId = project.pmId && chance(0.4) ? project.pmId : project.superintendentId ?? project.pmId!;
    const reviser = emp.get(reviserId)!;
    const before = s.values;
    let after: FormValues;
    let reason: string;
    if (s.templateId === "daily-report") {
      after = { ...before, crew_hours: ((before.crew_hours as number) ?? 8) + 1 };
      reason = "Hours corrected against the timesheets";
    } else {
      const extra = project.personnelIds.find((id) => !(before.attendees as string[]).includes(id));
      after = { ...before, attendees: extra ? [...(before.attendees as string[]), extra] : before.attendees, duration: 20 };
      reason = "Added a late arrival to attendance";
    }
    const changes = diffValues(t, before, after, lookups);
    if (!changes.length) continue;
    const revisedAt = new Date(new Date(s.submittedAt).getTime() + (18 + rnd() * 30) * 3600_000);
    const { signatures: voided, voided: list } = invalidateSignatures(t, changes, s.signatures, reviser.id, revisedAt.toISOString());
    versions.push({
      id: `${s.id}-v1`,
      submissionId: s.id,
      version: 1,
      values: before,
      signatures: s.signatures,
      attachments: s.attachments,
      editedBy: s.submittedBy,
      editedByName: s.submittedByName,
      editedAt: s.submittedAt,
      reason: "Original submission",
      changes: [],
      invalidatedSignatureIds: [],
    });
    // Older revisions were re-signed; the most recent few are still waiting.
    const resigned = s.formDate < recentCut;
    const resignAt = new Date(revisedAt.getTime() + 3 * 3600_000);
    const finalSigs: Signature[] = resigned
      ? [
          ...voided,
          ...list.map((v) => ({
            ...v,
            id: `${v.id}-r`,
            valid: true,
            signedAt: resignAt.toISOString(),
            invalidatedAt: undefined,
            invalidatedBy: undefined,
            invalidatedReason: undefined,
          })),
        ]
      : voided;
    s.values = after;
    s.signatures = finalSigs;
    s.version = 2;
    // The re-signing is an event on version 2, not a version of its own.
    if (resigned)
      versions.push({
        id: `${s.id}-v2-s1`,
        submissionId: s.id,
        version: 2,
        kind: "signature",
        values: after,
        signatures: finalSigs,
        attachments: s.attachments,
        editedBy: list[0]?.signerId ?? reviser.id,
        editedByName: list[0]?.signerName ?? name(reviser.id),
        editedAt: resignAt.toISOString(),
        reason: "Re-signed after version 2",
        changes: [],
        invalidatedSignatureIds: [],
      });
    s.revisedAt = revisedAt.toISOString();
    s.revisedBy = reviser.id;
    s.revisedByName = name(reviser.id);
    s.status = completionStatus(t, finalSigs, s.values);
    versions.push({
      id: `${s.id}-v2`,
      submissionId: s.id,
      version: 2,
      values: after,
      signatures: voided,
      attachments: s.attachments,
      editedBy: reviser.id,
      editedByName: name(reviser.id),
      editedAt: revisedAt.toISOString(),
      reason,
      changes,
      invalidatedSignatureIds: list.map((x) => x.id),
    });
  }

  // Approvals: the project's superintendent (or the PM, when the superintendent filed it) approved older records
  // from their own sign-in within a day. The last three workdays are still waiting, so approvers have requests on their home.
  // Three workdays back, so a Monday still has Thursday's and Friday's records waiting.
  const cutDate = new Date(end);
  for (let n = 0; n < 3; ) {
    cutDate.setDate(cutDate.getDate() - 1);
    if (cutDate.getDay() !== 0 && cutDate.getDay() !== 6) n++;
  }
  const approvalCut = ymd(cutDate);
  for (const s of submissions) {
    const t = getTemplate(s.templateId);
    const project = projects.find((p) => p.id === s.projectId)!;
    const added: Signature[] = [];
    for (const slot of t.signatures) {
      if (!isApproval(slot) || !slotRequired(t, slot, s.values) || s.formDate >= approvalCut) continue;
      if (s.signatures.some((g) => g.slot === slot.id && g.valid)) continue;
      const approver = slotApprovers(slot, project, s.submittedBy)[0];
      if (!approver) continue;
      added.push(signature(slot.id, emp.get(approver)!, new Date(new Date(s.submittedAt).getTime() + (2 + rnd() * 20) * 3600_000), 9));
    }
    if (!added.length || s.version !== 1) continue;
    const at = added[0].signedAt;
    versions.push(
      { id: `${s.id}-v1`, submissionId: s.id, version: 1, values: s.values, signatures: s.signatures, attachments: s.attachments, editedBy: s.submittedBy, editedByName: s.submittedByName, editedAt: s.submittedAt, reason: "Original submission", changes: [], invalidatedSignatureIds: [] },
      {
        id: `${s.id}-v1-s1`,
        submissionId: s.id,
        version: 1,
        kind: "signature",
        values: s.values,
        signatures: [...s.signatures, ...added],
        attachments: s.attachments,
        editedBy: added[0].signerId!,
        editedByName: added[0].signerName,
        editedAt: at,
        reason: `Approved (${added.map((g) => t.signatures.find((x) => x.id === g.slot)!.label).join(", ")})`,
        changes: [],
        invalidatedSignatureIds: [],
      },
    );
    s.signatures = [...s.signatures, ...added];
    s.status = completionStatus(t, s.signatures, s.values);
  }

  // Corrective actions are their own records. Older open ones were closed by the person assigned, with a note.
  const actions: CorrectiveAction[] = [];
  const FIXES = [
    "Fixed and walked it with the foreman. Photo of the corrected area attached.",
    "Done. Crew briefed at the morning huddle.",
    "Replaced and re-tagged. Checked again at end of shift.",
    "Corrected; added to Monday’s toolbox talk so it doesn’t come back.",
  ];
  for (const s of submissions.filter((x) => x.templateId === "site-inspection")) {
    const t = getTemplate(s.templateId);
    const rows = (s.values.corrective as (Record<string, string> & { _id: string })[]) ?? [];
    const later = new Set(rows.filter((r) => r._closeLater).map((r) => r._id));
    for (const r of rows) delete r._closeLater;
    for (const a of syncActions(t, s, [], s.submittedAt).upsert) {
      if (later.has(a.rowId) && a.ownerId) {
        const closedAt = new Date(`${a.due ?? s.formDate}T${pad(13 + Math.floor(rnd() * 4))}:${pad(Math.floor(rnd() * 59))}:00`);
        actions.push({ ...a, status: "closed", closedAt: closedAt.toISOString(), closedBy: a.ownerId, closedByName: name(a.ownerId), closeNote: pick(FIXES) });
      } else actions.push(a);
    }
  }

  return { submissions, versions, actions };
}
