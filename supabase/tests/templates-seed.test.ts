import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { templatesSeedSql } from "./harness";

// The templates live in the app (src/lib/forms/templates). supabase/seed/form_templates.sql is generated
// from them; this test fails when the two drift. Regenerate with: UPDATE_SEED=1 npm run test:rls
const FILE = path.resolve(import.meta.dirname, "../seed/form_templates.sql");

it("seed/form_templates.sql matches the app's templates", () => {
  const sql = templatesSeedSql();
  if (process.env.UPDATE_SEED || !existsSync(FILE)) writeFileSync(FILE, sql);
  expect(readFileSync(FILE, "utf8")).toBe(sql);
});
