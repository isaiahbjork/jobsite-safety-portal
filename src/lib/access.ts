// Role → tile defaults and the project/division visibility rules.
// The same model is enforced in Postgres by the RLS policies in supabase/migrations.

import type { Employee, Project, Role, Tile } from "./data/types";

export const ROLE_LABEL: Record<Role, string> = {
  employee: "Employee",
  foreman: "Foreman",
  superintendent: "Superintendent",
  project_engineer: "Project Engineer",
  project_manager: "Project Manager",
  division_manager: "Division Manager",
  payroll: "Payroll",
  accounting: "Accounting",
  hr: "HR",
  admin: "Administrator",
};

export const TILE_LABEL: Record<Tile, string> = {
  forms: "Safety forms",
  toolbox: "Toolbox talks",
  incident: "Report incident",
  library: "Safety library",
  my_forms: "My forms",
  records: "Records",
  people: "People & access",
  projects: "Projects & divisions",
  library_admin: "Manage library",
};

export type RoleTileMatrix = Record<Role, Tile[]>;

export const DEFAULT_ROLE_TILES: RoleTileMatrix = {
  employee: ["forms", "toolbox", "incident", "library", "my_forms"],
  foreman: ["forms", "toolbox", "incident", "library", "my_forms"],
  superintendent: ["forms", "toolbox", "incident", "library", "my_forms", "records"],
  project_engineer: ["forms", "incident", "library", "my_forms", "records"],
  project_manager: ["forms", "incident", "library", "my_forms", "records", "projects"],
  division_manager: ["incident", "library", "my_forms", "records", "projects"],
  payroll: ["library", "records"],
  accounting: ["library", "records"],
  hr: ["incident", "library", "records", "people", "library_admin"],
  admin: ["forms", "toolbox", "incident", "library", "my_forms", "records", "people", "projects", "library_admin"],
};

/** Roles that see every project's records company-wide (subject to tiles). */
export const COMPANY_WIDE_ROLES: Role[] = ["admin", "hr", "payroll", "accounting"];

export function tilesFor(employee: Employee, matrix: RoleTileMatrix = DEFAULT_ROLE_TILES): Tile[] {
  const set = new Set<Tile>();
  for (const role of employee.roles) for (const t of matrix[role] ?? []) set.add(t);
  for (const t of employee.access.extraTiles) set.add(t);
  for (const t of employee.access.removedTiles) set.delete(t);
  return [...set];
}

export function hasTile(employee: Employee, tile: Tile, matrix?: RoleTileMatrix) {
  return tilesFor(employee, matrix).includes(tile);
}

export function hasRole(employee: Employee, ...roles: Role[]) {
  return employee.roles.some((r) => roles.includes(r));
}

/**
 * Can this person see the project (and its records)? Mirrors public.can_access_project() in SQL:
 * company-wide roles, assignment (personnel, PM, superintendent), division manager of its division,
 * or an explicit project/division grant.
 */
export function canAccessProject(employee: Employee, project: Project, managedDivisionIds: string[] = []) {
  if (hasRole(employee, ...COMPANY_WIDE_ROLES)) return true;
  if (project.personnelIds.includes(employee.id)) return true;
  if (project.pmId === employee.id || project.superintendentId === employee.id) return true;
  if (managedDivisionIds.includes(project.divisionId)) return true;
  if (hasRole(employee, "division_manager") && employee.divisionId === project.divisionId) return true;
  if (employee.access.projectIds.includes(project.id)) return true;
  if (employee.access.divisionIds.includes(project.divisionId)) return true;
  return false;
}

/** Projects a person can start a form on: visible and not closed. */
export function canFileOnProject(employee: Employee, project: Project, managedDivisionIds: string[] = []) {
  return project.status !== "closed" && canAccessProject(employee, project, managedDivisionIds);
}

export function canReviseRecords(employee: Employee) {
  return hasRole(employee, "superintendent", "project_manager", "project_engineer", "division_manager", "admin");
}

export function fullName(e: Pick<Employee, "firstName" | "lastName">) {
  return `${e.firstName} ${e.lastName}`;
}

export function initials(e: Pick<Employee, "firstName" | "lastName">) {
  return `${e.firstName[0] ?? ""}${e.lastName[0] ?? ""}`.toUpperCase();
}

export function primaryRole(e: Employee): Role {
  const order: Role[] = [
    "admin",
    "division_manager",
    "project_manager",
    "superintendent",
    "project_engineer",
    "hr",
    "payroll",
    "accounting",
    "foreman",
    "employee",
  ];
  return order.find((r) => e.roles.includes(r)) ?? "employee";
}
