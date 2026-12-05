import type { FormTemplate } from "../schema";
import { dailyReport } from "./daily-report";
import { toolboxTalk } from "./toolbox-talk";
import { siteInspection } from "./site-inspection";
import { jha, preTaskPlan, craneLift } from "./planning";
import { hotWork, loto } from "./permits";
import { orientation, incident, nearMiss } from "./people";

/** Display order on the Forms screen. */
export const TEMPLATES: FormTemplate[] = [
  dailyReport,
  toolboxTalk,
  siteInspection,
  jha,
  preTaskPlan,
  craneLift,
  hotWork,
  loto,
  orientation,
  incident,
  nearMiss,
];

const byId = new Map(TEMPLATES.map((t) => [t.id, t]));

export function getTemplate(id: string): FormTemplate {
  const t = byId.get(id);
  if (!t) throw new Error(`Unknown form template: ${id}`);
  return t;
}

export function findTemplate(id: string): FormTemplate | undefined {
  return byId.get(id);
}
