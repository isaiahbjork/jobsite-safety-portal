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
  /** Reject dates after today (a report date, when an incident happened). */
  noFuture?: boolean;
}
export interface Option {
  value: string;
  label: string;
  /** Shown as a coloured badge (risk levels): on the form, the record and the PDF. */
  tone?: "ok" | "warn" | "bad";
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
  /** "person" picks from the employee list; "date" is a yyyy-mm-dd date; "textarea" grows as you type. */
  type: "text" | "textarea" | "number" | "select" | "date" | "person";
  options?: Option[];
  required?: boolean;
  unit?: string;
}
export interface TableField extends FieldBase {
  type: "table";
  columns: Column[];
  addLabel: string;
  minRows?: number;
  /** One row per checklist item answered "fail": rows are added for them, and each needs its own row to submit.
   *  The row keeps the item's key ("field.item") in `_item` and its label in `issueColumn`. */
  actionsForFailed?: { issueColumn: string };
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
  /** Buttons that start these forms on the same project (this draft stays saved). */
  startForms?: string[];
}
export interface ComputedField extends FieldBase {
  type: "computed";
  op: "sum" | "percent";
  of: string[]; // sum: fields to add; percent: [part, whole]
  unit?: string;
  /** Flag the value when it crosses this threshold. */
  warnAbove?: number;
  warnLabel?: string;
  /** Refuse to submit above this value. */
  blockAbove?: number;
  blockLabel?: string;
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
  /**
   * Who signs.
   *   submitter   the person who filed the form, from their own sign-in
   *   supervisor  an approval: the project's superintendent or PM, from their own sign-in, never the filer
   *   pm          an approval: the project's PM only, from their own sign-in, never the filer
   *   crew        everyone ticked on the form's crew list (pass the phone), plus visitors by typed name
   *   worker/any  a named person on the spot (pass the phone)
   * Approvals never block submitting: the slot becomes a request on the approver's home.
   */
  who: "submitter" | "supervisor" | "pm" | "crew" | "worker" | "any";
  /**
   * "worker" slots: the text field that names the person who signs (the operator, the fire watch). Only that person
   * signs, as the name written there: a roster employee from their roster entry, anyone else by that exact name.
   */
  namedBy?: string;
  /** "worker" slots: a separate person from the one who filed the form and from the project's approvers. */
  independent?: boolean;
  multiple?: boolean;
  required?: boolean;
  /** Required (and shown) only while this computed field is over its warnAbove threshold. */
  requiredWhenWarn?: string;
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
  /** One per project per form date (a Daily Report): starting another resumes or opens the one already there. */
  onePerProjectDay?: boolean;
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
