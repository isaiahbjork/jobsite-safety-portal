import type { FormTemplate } from "../schema";

const check = (id: string, label: string, items: [string, string][], description?: string) => ({
  id,
  title: label,
  description,
  fields: [
    {
      id: `${id}_items`,
      type: "checklist" as const,
      label,
      required: true,
      noteOnFail: true,
      items: items.map(([itemId, itemLabel]) => ({ id: itemId, label: itemLabel })),
    },
  ],
});

export const siteInspection: FormTemplate = {
  id: "site-inspection",
  version: 7,
  code: "SSI",
  name: "Site Safety Inspection",
  category: "inspection",
  description: "Walk the site section by section. Anything at risk needs a note and a corrective action.",
  icon: "inspection",
  minutes: 12,
  roles: ["foreman", "superintendent", "project_engineer", "project_manager", "division_manager", "admin"],
  context: { gps: true, weather: true },
  summary: ["score"],
  sections: [
    check("housekeeping", "Housekeeping and access", [
      ["walkways", "Walkways and stairs clear of debris and trip hazards"],
      ["material_storage", "Materials stacked, stable and away from edges"],
      ["waste", "Waste removed regularly; dumpsters not overfilled"],
      ["lighting", "Work areas and stairwells adequately lit"],
      ["signage", "Site signage, PPE and hazard signs posted"],
    ]),
    check("fall", "Fall protection", [
      ["edges", "Guardrails or covers at open edges over 6 ft"],
      ["holes", "Floor holes covered, secured and marked"],
      ["harness", "Harnesses inspected and tied off to rated anchors"],
      ["leading_edge", "Leading-edge work has a written plan"],
      ["rescue", "Rescue plan in place for suspended workers"],
    ]),
    check("access", "Scaffolds and ladders", [
      ["scaffold_tag", "Scaffolds tagged and inspected by a competent person"],
      ["planking", "Full planking, toe boards and guardrails on scaffolds"],
      ["ladder_condition", "Ladders in good condition, correct type for the task"],
      ["ladder_setup", "Ladders extend 3 ft above landing and are secured"],
    ]),
    check("electrical", "Electrical", [
      ["gfci", "GFCI protection on all temporary power"],
      ["cords", "Cords free of damage and kept out of water"],
      ["panels", "Panels closed, labelled, 36 in clear in front"],
      ["overhead", "Overhead power lines identified and clearance kept"],
    ]),
    check("excavation", "Excavation and trenching", [
      ["protective_system", "Trenches over 5 ft shored, sloped or boxed"],
      ["spoil", "Spoil piles at least 2 ft from the edge"],
      ["egress", "Ladder within 25 ft of workers in trenches over 4 ft"],
    ]),
    check("ppe", "PPE", [
      ["hard_hats", "Hard hats worn in required areas"],
      ["eyes", "Eye protection worn for cutting, grinding, overhead work"],
      ["hi_vis", "High-visibility vests worn near equipment and traffic"],
      ["hearing", "Hearing protection worn in high-noise areas"],
    ]),
    check("fire", "Fire prevention", [
      ["extinguishers", "Extinguishers charged, inspected and accessible"],
      ["flammables", "Flammables stored in approved containers and cabinets"],
      ["hot_work", "Hot work covered by a current permit"],
    ]),
    check("equipment", "Equipment and vehicles", [
      ["inspections", "Daily equipment inspections completed"],
      ["backup_alarms", "Backup alarms and lights working"],
      ["operators", "Operators trained and authorized for their machine"],
    ]),
    {
      id: "actions",
      title: "Corrective actions",
      description: "Every item marked at risk gets an action here. Say who owns it and when it’s due. Open actions go to the person assigned, who closes them with an after photo.",
      fields: [
        { id: "score", type: "computed", label: "Items safe", op: "percent", of: ["__checklist_pass", "__checklist_answered"], unit: "%" },
        {
          id: "corrective",
          type: "table",
          label: "Corrective actions",
          addLabel: "Add corrective action",
          actionsForFailed: { issueColumn: "issue" },
          columns: [
            { id: "issue", label: "Issue", type: "text", required: true },
            { id: "owner", label: "Assigned to", type: "person", required: true },
            { id: "due", label: "Due", type: "date", required: true },
            {
              id: "status",
              label: "Status",
              type: "select",
              options: [
                { value: "open", label: "Open" },
                { value: "fixed", label: "Fixed on the spot" },
              ],
            },
          ],
        },
        { id: "photos", type: "photos", label: "Photos", max: 12 },
        { id: "notes", type: "textarea", label: "Overall notes" },
      ],
    },
  ],
  signatures: [
    { id: "inspector", label: "Inspected by", who: "submitter", required: true, covers: "all", attestation: "I walked the site and recorded what I found." },
    {
      id: "super_ack",
      label: "Supervisor review",
      who: "supervisor",
      required: true,
      covers: ["actions"],
      attestation: "I have reviewed this inspection and its corrective actions.",
    },
  ],
};
