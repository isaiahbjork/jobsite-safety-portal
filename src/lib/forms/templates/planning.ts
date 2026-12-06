import type { FormTemplate, Option } from "../schema";

export const PPE_OPTIONS: Option[] = [
  { value: "hard_hat", label: "Hard hat" },
  { value: "glasses", label: "Safety glasses" },
  { value: "hi_vis", label: "Hi-vis" },
  { value: "gloves", label: "Gloves" },
  { value: "boots", label: "Safety-toe boots" },
  { value: "hearing", label: "Hearing protection" },
  { value: "respirator", label: "Respirator" },
  { value: "face_shield", label: "Face shield" },
  { value: "harness", label: "Fall harness" },
];

const RISK: Option[] = [
  { value: "low", label: "Low", tone: "ok" },
  { value: "medium", label: "Medium", tone: "warn" },
  { value: "high", label: "High", tone: "bad" },
];

export const jha: FormTemplate = {
  id: "jha",
  version: 4,
  code: "JHA",
  name: "Job Hazard Analysis",
  category: "planning",
  description: "Break a task into steps, list the hazards of each and how they’re controlled.",
  icon: "jha",
  minutes: 10,
  context: { gps: true, weather: true },
  summary: ["task"],
  sections: [
    {
      id: "task",
      title: "The task",
      fields: [
        { id: "task", type: "text", label: "Task", placeholder: "e.g. Set steel joists, level 3", required: true },
        { id: "location", type: "text", label: "Location on site", half: true },
        { id: "equipment", type: "text", label: "Tools and equipment", half: true },
        { id: "ppe", type: "multiselect", label: "PPE required", options: PPE_OPTIONS, required: true },
        {
          id: "crew",
          type: "personnel",
          label: "Crew on this task",
          help: "Everyone assigned to the job is listed. Untick anyone not doing this task; each person signs the review below.",
          prefillAssigned: true,
          required: true,
          minCount: 1,
        },
      ],
    },
    {
      id: "steps",
      title: "Steps, hazards, controls",
      fields: [
        {
          id: "steps",
          type: "table",
          label: "Job steps",
          addLabel: "Add step",
          minRows: 1,
          required: true,
          columns: [
            { id: "step", label: "Step", type: "textarea", required: true },
            { id: "hazards", label: "Hazards", type: "textarea", required: true },
            { id: "controls", label: "Controls", type: "textarea", required: true },
            { id: "risk", label: "Risk", type: "select", options: RISK, required: true },
          ],
        },
        { id: "hazard_photos", type: "photos", label: "Hazard photos", help: "The work area, the edge, the load: whatever the crew should see before starting.", max: 8 },
        {
          id: "permits",
          type: "multiselect",
          label: "Permits this task needs",
          options: [
            { value: "hot_work", label: "Hot work" },
            { value: "confined", label: "Confined space" },
            { value: "loto", label: "Lockout/tagout" },
            { value: "crane", label: "Crane lift plan" },
            { value: "excavation", label: "Excavation" },
            { value: "none", label: "None" },
          ],
        },
      ],
    },
  ],
  signatures: [
    { id: "preparer", label: "Prepared by", who: "submitter", required: true, covers: "all", attestation: "I prepared this analysis for the task above." },
    { id: "crew", label: "Crew review", who: "crew", multiple: true, required: true, covers: "all", attestation: "I reviewed these hazards and controls before starting." },
    { id: "supervisor", label: "Supervisor approval", who: "supervisor", required: true, covers: "all", attestation: "The controls are adequate for this task." },
  ],
};

export const preTaskPlan: FormTemplate = {
  id: "pre-task-plan",
  version: 5,
  code: "PTP",
  name: "Pre Task Plan",
  category: "planning",
  description: "The crew’s plan for today’s tasks, filled in together before work starts.",
  icon: "ptp",
  minutes: 5,
  context: { gps: true, weather: true },
  summary: ["tasks"],
  sections: [
    {
      id: "plan",
      title: "Today’s tasks",
      fields: [
        {
          id: "tasks",
          type: "table",
          label: "Tasks",
          addLabel: "Add task",
          minRows: 1,
          required: true,
          columns: [
            { id: "task", label: "Task", type: "text", required: true },
            { id: "hazards", label: "Hazards", type: "textarea", required: true },
            { id: "controls", label: "Controls", type: "textarea", required: true },
          ],
        },
        { id: "ppe", type: "multiselect", label: "PPE for today", options: PPE_OPTIONS, required: true },
      ],
    },
    {
      id: "checks",
      title: "Before we start",
      fields: [
        {
          id: "readiness",
          type: "checklist",
          required: true,
          label: "Readiness",
          labels: { pass: "Yes", fail: "No", na: "N/A" },
          noteOnFail: true,
          items: [
            { id: "trained", label: "Everyone is trained for today’s tasks" },
            { id: "tools", label: "Tools and equipment inspected" },
            { id: "permits", label: "Permits in place where needed" },
            { id: "other_trades", label: "Coordinated with other trades in the area" },
            { id: "stop_work", label: "Crew knows they can stop work if unsafe" },
          ],
        },
        { id: "emergency", type: "info", label: "Nearest hospital and muster point are printed on the form from the project record." },
      ],
    },
    {
      id: "crew",
      title: "Crew",
      fields: [{ id: "crew", type: "personnel", label: "Crew on this plan", prefillAssigned: true, required: true, minCount: 1 }],
    },
  ],
  signatures: [
    { id: "lead", label: "Crew lead", who: "submitter", required: true, covers: "all", attestation: "I led this pre-task plan with the crew." },
    { id: "crew", label: "Crew sign-off", who: "crew", multiple: true, required: true, covers: ["plan", "checks"], attestation: "I took part in this plan." },
  ],
};

export const craneLift: FormTemplate = {
  id: "crane-lift",
  version: 5,
  code: "CLP",
  name: "Crane Lift / Pick Plan",
  category: "permit",
  description: "Load, rigging, crane capacity at radius and site conditions for a planned pick.",
  icon: "crane",
  minutes: 12,
  roles: ["foreman", "superintendent", "project_engineer", "project_manager", "admin"],
  context: { gps: true, weather: true },
  summary: ["load_desc", "capacity_used"],
  sections: [
    {
      id: "crew",
      title: "Crane and crew",
      fields: [
        { id: "crane", type: "text", label: "Crane make and model", required: true, half: true },
        { id: "crane_type", type: "select", label: "Type", half: true, options: [
          { value: "mobile_hyd", label: "Mobile hydraulic" },
          { value: "crawler", label: "Crawler" },
          { value: "tower", label: "Tower" },
          { value: "boom_truck", label: "Boom truck" },
        ] },
        { id: "operator", type: "text", label: "Operator", required: true, half: true },
        { id: "operator_cert", type: "text", label: "Operator certification #", required: true, half: true },
        { id: "signal", type: "text", label: "Qualified rigger / signal person", required: true },
      ],
    },
    {
      id: "load",
      title: "Load and capacity",
      fields: [
        { id: "load_desc", type: "text", label: "Load", placeholder: "e.g. RTU-2, rooftop unit", required: true },
        { id: "load_weight", type: "number", label: "Load weight", unit: "lb", min: 0, required: true, half: true },
        { id: "rigging_weight", type: "number", label: "Rigging weight", unit: "lb", min: 0, required: true, half: true },
        { id: "total_weight", type: "computed", label: "Total pick weight", op: "sum", of: ["load_weight", "rigging_weight"], unit: "lb" },
        { id: "radius", type: "number", label: "Max radius", unit: "ft", min: 0, required: true, half: true },
        { id: "boom", type: "number", label: "Boom length", unit: "ft", min: 0, half: true },
        { id: "chart_capacity", type: "number", label: "Chart capacity at radius", unit: "lb", min: 0, required: true },
        {
          id: "capacity_used",
          type: "computed",
          label: "Capacity used",
          op: "percent",
          of: ["total_weight", "chart_capacity"],
          unit: "%",
          warnAbove: 75,
          warnLabel: "Critical lift: the PM signs off",
          blockAbove: 100,
          blockLabel: "Over the crane’s chart capacity at this radius. Re-plan the lift: a shorter radius, a bigger crane or a lighter pick.",
        },
      ],
    },
    {
      id: "site",
      title: "Site conditions",
      fields: [
        { id: "ground", type: "radio", label: "Ground under outriggers", required: true, options: [
          { value: "mats", label: "Crane mats" },
          { value: "pads", label: "Outrigger pads on compacted base" },
          { value: "slab", label: "Structural slab (engineer approved)" },
        ] },
        { id: "power_lines", type: "yesno", label: "Power lines within 20 ft of the crane or load?", required: true },
        { id: "power_controls", type: "textarea", label: "Clearance and controls", showIf: { field: "power_lines", equals: true }, required: true },
        { id: "wind_limit", type: "number", label: "Wind limit for this lift", unit: "mph", half: true },
        {
          id: "precheck",
          type: "checklist",
          required: true,
          label: "Pre-lift checks",
          labels: { pass: "Done", fail: "Not done", na: "N/A" },
          noteOnFail: true,
          items: [
            { id: "exclusion", label: "Exclusion zone barricaded" },
            { id: "rigging_inspected", label: "Rigging inspected and tagged" },
            { id: "taglines", label: "Tag lines attached" },
            { id: "comms", label: "Radio or hand signals agreed" },
            { id: "meeting", label: "Pre-lift meeting held with everyone involved" },
          ],
        },
      ],
    },
  ],
  signatures: [
    { id: "supervisor", label: "Lift supervisor", who: "submitter", required: true, covers: "all", attestation: "This lift is planned within the crane’s rated capacity." },
    { id: "operator", label: "Crane operator", who: "worker", namedBy: "operator", independent: true, required: true, covers: ["crew", "load", "site"], attestation: "I reviewed the load chart and conditions." },
    { id: "rigger", label: "Rigger / signal person", who: "worker", namedBy: "signal", independent: true, required: true, covers: ["crew", "load", "site"], attestation: "I inspected the rigging for this load." },
    { id: "pm", label: "PM sign-off (critical lift)", who: "pm", requiredWhenWarn: "capacity_used", covers: "all", attestation: "I reviewed this critical lift plan and the pre-lift meeting, and approve it." },
  ],
};
