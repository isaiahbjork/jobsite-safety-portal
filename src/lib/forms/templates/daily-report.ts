import type { FormTemplate } from "../schema";

export const dailyReport: FormTemplate = {
  id: "daily-report",
  version: 4,
  code: "DR",
  name: "Daily Report",
  category: "daily",
  description: "Crew, hours, work performed, deliveries, delays and site photos for the day.",
  icon: "daily",
  minutes: 6,
  roles: ["foreman", "superintendent", "project_engineer", "project_manager", "admin"],
  dateField: "report_date",
  context: { gps: true, weather: true },
  summary: ["crew", "work_performed"],
  sections: [
    {
      id: "crew",
      title: "Crew on site",
      description: "Everyone assigned to the job is listed. Untick anyone who wasn’t here today.",
      fields: [
        { id: "report_date", type: "date", label: "Report date", required: true, half: true, help: "Today by default. Change it to file a missed day." },
        { id: "crew", type: "personnel", label: "Company crew", prefillAssigned: true, required: true, minCount: 1 },
        { id: "crew_hours", type: "number", label: "Hours per person", unit: "hrs", min: 0, max: 16, step: 0.5, required: true, half: true },
        { id: "start_time", type: "time", label: "Shift start", half: true },
        {
          id: "subs",
          type: "table",
          carryForward: true,
          label: "Subcontractors on site",
          addLabel: "Add subcontractor",
          columns: [
            { id: "company", label: "Company", type: "text", required: true },
            { id: "trade", label: "Trade", type: "text" },
            { id: "headcount", label: "Workers", type: "number" },
            { id: "hours", label: "Hours", type: "number", unit: "hrs" },
          ],
        },
      ],
    },
    {
      id: "work",
      title: "Work performed",
      fields: [
        {
          id: "work_performed",
          type: "textarea",
          label: "What got done today",
          placeholder: "Areas, quantities, milestones…",
          required: true,
        },
        { id: "areas", type: "text", label: "Areas / levels worked", placeholder: "e.g. Level 2 east, stair 1" },
        { id: "deliveries", type: "textarea", label: "Deliveries and materials received" },
        {
          id: "equipment",
          type: "table",
          carryForward: true,
          label: "Equipment on site",
          addLabel: "Add equipment",
          columns: [
            { id: "item", label: "Equipment", type: "text", required: true },
            { id: "hours", label: "Hours used", type: "number", unit: "hrs" },
            {
              id: "status",
              label: "Status",
              type: "select",
              options: [
                { value: "working", label: "Working" },
                { value: "idle", label: "Idle" },
                { value: "down", label: "Down for repair" },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "delays",
      title: "Delays and issues",
      fields: [
        { id: "had_delays", type: "yesno", label: "Any delays today?", required: true },
        {
          id: "delay_causes",
          type: "multiselect",
          label: "Cause",
          showIf: { field: "had_delays", equals: true },
          required: true,
          options: [
            { value: "weather", label: "Weather" },
            { value: "material", label: "Material" },
            { value: "inspection", label: "Inspection" },
            { value: "rfi", label: "Design / RFI" },
            { value: "labor", label: "Labor" },
            { value: "owner", label: "Owner" },
            { value: "other", label: "Other" },
          ],
        },
        { id: "delay_hours", type: "number", label: "Hours lost", unit: "hrs", showIf: { field: "had_delays", equals: true }, half: true },
        { id: "delay_notes", type: "textarea", label: "What happened", showIf: { field: "had_delays", equals: true }, required: true },
      ],
    },
    {
      id: "safety",
      title: "Safety",
      fields: [
        { id: "toolbox_held", type: "yesno", label: "Toolbox talk held today?", required: true },
        { id: "incidents", type: "yesno", label: "Any injuries, incidents or near misses?", required: true },
        {
          id: "incident_note",
          type: "info",
          label: "File an Incident or Near Miss report as well, before the end of the shift.",
          tone: "warning",
          showIf: { field: "incidents", equals: true },
        },
        { id: "visitors", type: "textarea", label: "Visitors and inspectors", placeholder: "Name, company, reason" },
      ],
    },
    {
      id: "media",
      title: "Photos and notes",
      fields: [
        { id: "photos", type: "photos", label: "Site photos", max: 12 },
        { id: "files", type: "files", label: "Attachments", max: 5, help: "Delivery tickets, inspection cards, sketches." },
        { id: "notes", type: "textarea", label: "Notes for the office" },
      ],
    },
  ],
  signatures: [
    {
      id: "submitter",
      label: "Submitted by",
      who: "submitter",
      required: true,
      covers: "all",
      attestation: "This report is an accurate record of today’s work on site.",
    },
  ],
};
