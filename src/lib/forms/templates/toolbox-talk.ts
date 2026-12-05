import type { FormTemplate } from "../schema";

export const toolboxTalk: FormTemplate = {
  id: "toolbox-talk",
  version: 2,
  code: "TT",
  name: "Toolbox Talk",
  category: "training",
  description: "Pick a topic from the library, run the talk, collect crew sign-in.",
  icon: "toolbox",
  minutes: 4,
  roles: ["foreman", "superintendent", "project_engineer", "project_manager", "admin"],
  context: { gps: true, weather: false },
  summary: ["topic", "attendees"],
  sections: [
    {
      id: "topic",
      title: "Topic",
      fields: [
        { id: "topic", type: "topic", label: "Today’s topic", required: true },
        { id: "duration", type: "number", label: "Length of talk", unit: "min", min: 1, max: 120, half: true },
        {
          id: "language",
          type: "select",
          label: "Language",
          half: true,
          options: [
            { value: "en", label: "English" },
            { value: "es", label: "Spanish" },
            { value: "both", label: "English and Spanish" },
          ],
        },
        { id: "discussion", type: "textarea", label: "Crew questions and comments", placeholder: "What came up, concerns raised" },
      ],
    },
    {
      id: "attendance",
      title: "Attendance",
      description: "Tick everyone who attended, then pass the phone round for signatures.",
      fields: [
        { id: "attendees", type: "personnel", label: "Attendees", prefillAssigned: true, required: true, minCount: 1 },
        { id: "photos", type: "photos", label: "Photo of the talk", max: 3 },
      ],
    },
  ],
  signatures: [
    {
      id: "presenter",
      label: "Presenter",
      who: "submitter",
      required: true,
      covers: "all",
      attestation: "I presented this topic to the crew listed.",
    },
    {
      id: "crew",
      label: "Crew sign-in",
      who: "crew",
      multiple: true,
      required: true,
      covers: ["topic"],
      attestation: "I attended this toolbox talk and understood it.",
    },
  ],
};
