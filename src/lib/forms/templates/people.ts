import type { FormTemplate } from "../schema";

export const orientation: FormTemplate = {
  id: "orientation",
  version: 3,
  code: "JSO",
  name: "Jobsite Orientation",
  category: "training",
  description: "First-day orientation for anyone new to the site, including subcontractor workers.",
  icon: "badge",
  minutes: 8,
  roles: ["foreman", "superintendent", "project_engineer", "project_manager", "hr", "admin"],
  context: { gps: true, weather: false },
  summary: ["worker_name", "worker_company"],
  sections: [
    {
      id: "worker",
      title: "New worker",
      fields: [
        { id: "worker_name", type: "text", label: "Full name", required: true },
        { id: "worker_company", type: "text", label: "Company", required: true, half: true },
        { id: "worker_trade", type: "text", label: "Trade", half: true },
        { id: "worker_phone", type: "text", label: "Mobile", half: true },
        { id: "emergency_contact", type: "text", label: "Emergency contact (name and phone)", required: true, half: true },
        { id: "certs", type: "multiselect", label: "Certifications shown", options: [
          { value: "osha10", label: "OSHA 10" },
          { value: "osha30", label: "OSHA 30" },
          { value: "first_aid", label: "First aid / CPR" },
          { value: "forklift", label: "Forklift" },
          { value: "aerial", label: "Aerial lift" },
          { value: "rigging", label: "Rigging / signal" },
          { value: "fall", label: "Fall protection" },
        ] },
        { id: "card_photo", type: "photos", label: "Photo of cards", max: 4 },
      ],
    },
    {
      id: "covered",
      title: "Topics covered",
      fields: [
        {
          id: "topics",
          type: "checklist",
          required: true,
          label: "Covered with the worker",
          labels: { pass: "Covered", fail: "Not yet", na: "N/A" },
          noNa: true,
          items: [
            { id: "hazards", label: "Site-specific hazards and restricted areas" },
            { id: "exits", label: "Emergency exits, alarm and muster point" },
            { id: "first_aid", label: "First aid kit and AED locations" },
            { id: "ppe", label: "PPE required on this site" },
            { id: "reporting", label: "Reporting injuries and near misses" },
            { id: "stop_work", label: "Stop-work authority" },
            { id: "fall", label: "Fall protection rules" },
            { id: "sds", label: "Where to find SDS" },
            { id: "access", label: "Parking, access and sign-in" },
          ],
        },
      ],
    },
  ],
  signatures: [
    { id: "worker", label: "Worker", who: "worker", namedBy: "worker_name", independent: true, required: true, covers: "all", attestation: "I received this orientation and will follow the site rules." },
    { id: "given_by", label: "Orientation given by", who: "submitter", required: true, covers: "all", attestation: "I covered the topics above." },
  ],
};

const BODY_PARTS = [
  ["head", "Head"],
  ["eyes", "Eyes"],
  ["neck", "Neck"],
  ["back", "Back"],
  ["shoulder", "Shoulder"],
  ["arm", "Arm"],
  ["hand", "Hand / fingers"],
  ["leg", "Leg"],
  ["knee", "Knee"],
  ["foot", "Foot / toes"],
  ["internal", "Internal"],
].map(([value, label]) => ({ value, label }));

export const incident: FormTemplate = {
  id: "incident",
  version: 6,
  code: "IAR",
  name: "Incident / Accident Report",
  category: "incident",
  description: "Injuries, illness, property damage or vehicle incidents. File the same shift.",
  icon: "incident",
  minutes: 10,
  context: { gps: true, weather: true },
  summary: ["incident_type", "severity"],
  sections: [
    {
      id: "what",
      title: "What happened",
      fields: [
        { id: "occurred_at", type: "datetime", label: "When it happened", required: true, noFuture: true },
        { id: "location", type: "text", label: "Where on site", required: true },
        { id: "incident_type", type: "radio", label: "Type", required: true, options: [
          { value: "injury", label: "Injury" },
          { value: "illness", label: "Illness" },
          { value: "property", label: "Property damage" },
          { value: "vehicle", label: "Vehicle" },
          { value: "environmental", label: "Spill / environmental" },
        ] },
        { id: "severity", type: "radio", label: "Severity", required: true, options: [
          { value: "first_aid", label: "First aid only" },
          { value: "medical", label: "Medical treatment" },
          { value: "restricted", label: "Restricted duty" },
          { value: "lost_time", label: "Lost time" },
          { value: "serious", label: "Hospitalized / serious" },
        ] },
        { id: "serious_note", type: "info", tone: "warning", label: "Call the safety director now. Serious injuries must be reported to OSHA within 24 hours.", showIf: { field: "severity", equals: "serious" } },
        { id: "description", type: "textarea", label: "Describe what happened", placeholder: "Sequence of events, task being done, equipment involved", required: true },
        { id: "immediate", type: "textarea", label: "Immediate actions taken", required: true },
      ],
    },
    {
      id: "person",
      title: "Person involved",
      fields: [
        { id: "person_name", type: "text", label: "Name", showIf: { field: "incident_type", in: ["injury", "illness", "vehicle"] }, required: true },
        { id: "person_company", type: "text", label: "Company", half: true, showIf: { field: "incident_type", in: ["injury", "illness", "vehicle"] } },
        { id: "person_role", type: "text", label: "Job title", half: true, showIf: { field: "incident_type", in: ["injury", "illness", "vehicle"] } },
        { id: "body_parts", type: "multiselect", label: "Body parts affected", options: BODY_PARTS, showIf: { field: "incident_type", in: ["injury", "illness"] } },
        { id: "treatment", type: "text", label: "Treatment given / clinic", showIf: { field: "incident_type", in: ["injury", "illness"] } },
      ],
    },
    {
      id: "witnesses",
      title: "Witnesses",
      fields: [
        {
          id: "witnesses",
          type: "table",
          label: "Witnesses",
          addLabel: "Add witness",
          columns: [
            { id: "name", label: "Name", type: "text", required: true },
            { id: "phone", label: "Phone", type: "text" },
            { id: "statement", label: "What they saw", type: "text" },
          ],
        },
      ],
    },
    {
      id: "cause",
      title: "Cause and prevention",
      fields: [
        { id: "root_cause", type: "select", label: "Main cause", options: [
          { value: "unsafe_condition", label: "Unsafe condition" },
          { value: "unsafe_act", label: "Unsafe act" },
          { value: "equipment", label: "Equipment failure" },
          { value: "procedure", label: "No / unclear procedure" },
          { value: "training", label: "Training gap" },
          { value: "unknown", label: "Under investigation" },
        ] },
        { id: "corrective", type: "textarea", label: "Corrective actions" },
        { id: "recordable", type: "yesno", label: "OSHA recordable?", help: "HR confirms this on review." },
        { id: "photos", type: "photos", label: "Photos of the scene", max: 12 },
        { id: "files", type: "files", label: "Attachments", max: 5 },
      ],
    },
  ],
  signatures: [
    { id: "reporter", label: "Reported by", who: "submitter", required: true, covers: "all", attestation: "This account is accurate to the best of my knowledge." },
    { id: "supervisor", label: "Supervisor review", who: "supervisor", required: true, covers: "all", attestation: "I reviewed this report." },
    { id: "injured", label: "Injured person", who: "worker", namedBy: "person_name", covers: ["what", "person"], attestation: "This describes what happened to me." },
  ],
};

export const nearMiss: FormTemplate = {
  id: "near-miss",
  version: 4,
  code: "NMR",
  name: "Near Miss Report",
  category: "incident",
  description: "Something almost went wrong. Two minutes now prevents the next injury.",
  icon: "nearmiss",
  minutes: 2,
  context: { gps: true, weather: true },
  summary: ["category", "potential"],
  sections: [
    {
      id: "what",
      title: "What happened",
      fields: [
        { id: "occurred_at", type: "datetime", label: "When", required: true, noFuture: true },
        { id: "location", type: "text", label: "Where on site", required: true },
        { id: "category", type: "radio", label: "What kind", required: true, options: [
          { value: "fall", label: "Fall / dropped object" },
          { value: "struck", label: "Struck by" },
          { value: "caught", label: "Caught between" },
          { value: "electrical", label: "Electrical" },
          { value: "vehicle", label: "Vehicle / equipment" },
          { value: "other", label: "Other" },
        ] },
        { id: "description", type: "textarea", label: "Describe it", required: true },
        { id: "potential", type: "radio", label: "Could have caused", required: true, options: [
          { value: "minor", label: "Minor injury" },
          { value: "serious", label: "Serious injury" },
          { value: "fatal", label: "Fatality" },
        ] },
      ],
    },
    {
      id: "fix",
      title: "Fix",
      fields: [
        { id: "immediate", type: "textarea", label: "What was done right away" },
        { id: "suggestion", type: "textarea", label: "How do we stop it happening again?" },
        { id: "photos", type: "photos", label: "Photos", max: 6 },
      ],
    },
  ],
  signatures: [{ id: "reporter", label: "Reported by", who: "submitter", required: true, covers: "all", attestation: "Reported in good faith." }],
};
