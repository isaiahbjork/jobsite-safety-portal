import type { FormTemplate } from "../schema";

export const hotWork: FormTemplate = {
  id: "hot-work",
  version: 3,
  code: "HWP",
  name: "Hot Work Permit",
  category: "permit",
  description: "Welding, cutting, grinding or torch work, with fire watch and final check.",
  icon: "flame",
  minutes: 6,
  roles: ["foreman", "superintendent", "project_engineer", "admin"],
  context: { gps: true, weather: true },
  summary: ["work_type", "location"],
  sections: [
    {
      id: "work",
      title: "The work",
      fields: [
        { id: "work_type", type: "multiselect", label: "Type of hot work", required: true, options: [
          { value: "welding", label: "Welding" },
          { value: "cutting", label: "Torch cutting" },
          { value: "brazing", label: "Brazing / soldering" },
          { value: "grinding", label: "Grinding" },
          { value: "roofing", label: "Torch-applied roofing" },
        ] },
        { id: "location", type: "text", label: "Exact location", required: true },
        { id: "performed_by", type: "text", label: "Performed by", required: true, half: true },
        { id: "company", type: "text", label: "Company", half: true },
        { id: "valid_from", type: "time", label: "Permit valid from", required: true, half: true },
        { id: "valid_to", type: "time", label: "Permit expires", required: true, half: true },
      ],
    },
    {
      id: "precautions",
      title: "Precautions",
      fields: [
        {
          id: "precautions",
          type: "checklist",
          required: true,
          label: "Before work starts",
          labels: { pass: "Yes", fail: "No", na: "N/A" },
          noteOnFail: true,
          items: [
            { id: "sprinklers", label: "Sprinklers and detection in service (or impairment logged)" },
            { id: "combustibles", label: "Combustibles moved 35 ft away or covered with fire blankets" },
            { id: "floors", label: "Floors swept; openings and cracks covered" },
            { id: "extinguisher", label: "Charged extinguisher within reach" },
            { id: "cylinders", label: "Gas cylinders secured upright, valves and hoses checked" },
            { id: "ventilation", label: "Ventilation adequate for fumes" },
          ],
        },
      ],
    },
    {
      id: "firewatch",
      title: "Fire watch",
      fields: [
        { id: "fire_watch", type: "text", label: "Fire watch", required: true, half: true },
        { id: "watch_minutes", type: "select", label: "Watch after work ends", required: true, half: true, options: [
          { value: "30", label: "30 minutes" },
          { value: "60", label: "60 minutes" },
          { value: "120", label: "2 hours" },
        ] },
        { id: "final_check", type: "time", label: "Final check completed at", help: "Fill in once the watch is over." },
      ],
    },
  ],
  signatures: [
    { id: "issuer", label: "Permit issued by", who: "submitter", required: true, covers: "all", attestation: "The precautions above are in place." },
    { id: "worker", label: "Hot work operator", who: "worker", namedBy: "performed_by", independent: true, required: true, covers: ["work", "precautions"], attestation: "I understand the permit conditions." },
    { id: "watch", label: "Fire watch", who: "worker", namedBy: "fire_watch", required: true, covers: ["firewatch"], attestation: "I will stay for the full fire watch." },
  ],
};

export const loto: FormTemplate = {
  id: "loto",
  version: 4,
  code: "LOTO",
  name: "Lockout/Tagout",
  category: "permit",
  description: "Isolation points, locks and zero-energy check before servicing equipment.",
  icon: "lock",
  minutes: 7,
  roles: ["foreman", "superintendent", "project_engineer", "admin"],
  context: { gps: true, weather: false },
  summary: ["equipment"],
  sections: [
    {
      id: "equipment",
      title: "Equipment",
      fields: [
        { id: "equipment", type: "text", label: "Equipment / system", placeholder: "e.g. Panel LP-2A, AHU-1", required: true },
        { id: "reason", type: "text", label: "Reason for lockout", required: true },
        { id: "energy", type: "multiselect", label: "Energy sources", required: true, options: [
          { value: "electrical", label: "Electrical" },
          { value: "hydraulic", label: "Hydraulic" },
          { value: "pneumatic", label: "Pneumatic" },
          { value: "mechanical", label: "Mechanical" },
          { value: "thermal", label: "Thermal" },
          { value: "chemical", label: "Chemical" },
          { value: "gravity", label: "Gravity / stored" },
        ] },
      ],
    },
    {
      id: "isolation",
      title: "Isolation",
      fields: [
        {
          id: "points",
          type: "table",
          label: "Isolation points",
          addLabel: "Add isolation point",
          minRows: 1,
          required: true,
          columns: [
            { id: "point", label: "Point", type: "text", required: true },
            { id: "device", label: "Device", type: "text" },
            { id: "lock", label: "Lock #", type: "text", required: true },
          ],
        },
        { id: "notified", type: "yesno", label: "Affected employees notified?", required: true },
        { id: "zero_energy", type: "yesno", label: "Zero energy verified (try-start / meter)?", required: true },
        { id: "verify_method", type: "text", label: "How it was verified", showIf: { field: "zero_energy", equals: true } },
        { id: "authorized", type: "personnel", label: "Authorized employees", required: true, minCount: 1 },
      ],
    },
    {
      id: "release",
      title: "Release",
      description: "Complete when the work is done and equipment is restored.",
      fields: [
        { id: "released_at", type: "time", label: "Locks removed at" },
        { id: "release_notes", type: "textarea", label: "Notes" },
      ],
    },
  ],
  signatures: [
    { id: "authorized", label: "Authorized employee", who: "submitter", required: true, covers: ["equipment", "isolation"], attestation: "I applied my lock and verified zero energy." },
    { id: "supervisor", label: "Supervisor review", who: "supervisor", required: true, covers: "all", attestation: "I reviewed this lockout and the isolation points." },
  ],
};
