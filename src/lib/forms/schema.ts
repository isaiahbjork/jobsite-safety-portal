// The template schema behind every form. Templates are plain JSON-compatible data:
// in Supabase they live in public.form_templates (jsonb), here they ship as typed modules.
// Adding a form means adding a template, not writing a screen.

import type { Role } from "../data/types";

export type Condition =
  | { field: string; equals: unknown }
  | { field: string; in: unknown[] }
  | { field: string; truthy: true };

interface FieldBase {
  id: string;
  label: string;
  help?: string;
  required?: boolean;
  showIf?: Condition;
  /** Half-width on wide screens. Phones always stack. */
  half?: boolean;
  /** Start a new form with this value copied from the last one filed on the same project (crews, subs, equipment). */
  carryForward?: boolean;
}

export interface TextField extends FieldBase {
  type: "text" | "textarea";
  placeholder?: string;
  maxLength?: number;
}
export interface NumberField extends FieldBase {
  type: "number";
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
}
export interface DateTimeField extends FieldBase {
  type: "date" | "time" | "datetime";
}
export interface Option {
  value: string;
  label: string;
}
export interface ChoiceField extends FieldBase {
  type: "select" | "radio" | "multiselect";
  options: Option[];
}
export interface YesNoField extends FieldBase {
  type: "yesno";
}
export interface ChecklistItem {
  id: string;
  label: string;
  help?: string;
}
export interface ChecklistField extends FieldBase {
  type: "checklist";
  items: ChecklistItem[];
  /** Response labels. Defaults to Safe / At risk / N/A. */
  labels?: { pass: string; fail: string; na: string };
  /** Hide the N/A choice. */
  noNa?: boolean;
  /** A note is required for any "fail" answer. */
  noteOnFail?: boolean;
}
export interface Column {
  id: string;
  label: string;
  type: "text" | "number" | "select";
  options?: Option[];
  required?: boolean;
  unit?: string;
}
export interface TableField extends FieldBase {
  type: "table";
  columns: Column[];
  addLabel: string;
  minRows?: number;
}
export interface PersonnelField extends FieldBase {
  type: "personnel";
  /** Pre-select everyone assigned to the project. */
  prefillAssigned?: boolean;
  minCount?: number;
}
export interface MediaField extends FieldBase {
  type: "photos" | "files";
  max: number;
}
export interface TopicField extends FieldBase {
  type: "topic";
}
export interface InfoField extends FieldBase {
  type: "info";
  tone?: "neutral" | "warning";
}
export interface ComputedField extends FieldBase {
  type: "computed";
  op: "sum" | "percent";
  of: string[]; // sum: fields to add; percent: [part, whole]
  unit?: string;
  /** Flag the value when it crosses this threshold. */
  warnAbove?: number;
  warnLabel?: string;
}

export type Field =
  | TextField
  | NumberField
  | DateTimeField
  | ChoiceField
  | YesNoField
  | ChecklistField
  | TableField
  | PersonnelField
  | MediaField
  | TopicField
  | InfoField
  | ComputedField;

export type FieldType = Field["type"];

export interface Section {
  id: string;
  title: string;
  description?: string;
  fields: Field[];
}

export interface SignatureSlot {
  id: string;
  label: string;
  /** Who is expected to sign. "crew" slots accept any number of signers. */
  who: "submitter" | "supervisor" | "crew" | "worker" | "any";
  multiple?: boolean;
  required?: boolean;
  /** Sections the signature attests to. A change in any of them voids the signature. */
  covers: "all" | string[];
  attestation: string;
}

export type FormCategory = "daily" | "planning" | "permit" | "inspection" | "training" | "incident";

export interface FormTemplate {
  id: string;
  version: number;
  code: string;
  name: string;
  category: FormCategory;
  description: string;
  icon: string;
  minutes: number;
  /** Roles that may start this form. Omit for everyone with the Safety forms tile. */
  roles?: Role[];
  /** System context captured at start. */
  context: { gps: boolean; weather: boolean };
  sections: Section[];
  signatures: SignatureSlot[];
  /** Date field that sets the record's form date (e.g. a report filed the morning after). Defaults to the start date. */
  dateField?: string;
  /** Field ids used to build the one-line summary in lists and the records table. */
  summary?: string[];
}

export const CATEGORY_LABEL: Record<FormCategory, string> = {
  daily: "Daily",
  planning: "Planning",
  permit: "Permits",
  inspection: "Inspections",
  training: "Training",
  incident: "Incidents",
};

export interface ChecklistAnswer {
  r: "pass" | "fail" | "na" | null;
  note?: string;
  /** Attachment ids of photos taken for this item. */
  photos?: string[];
}

export type TableRow = Record<string, string> & { _id: string };
