// Loads the real migrations into PGlite (Postgres compiled to WASM) with the small slice of Supabase's
// auth and storage schemas they depend on, so the RLS policies run exactly as written.

import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { TEMPLATES } from "@/lib/forms/templates";

const ROOT = path.resolve(import.meta.dirname, "..");

// What Supabase provides before any migration runs.
const SUPABASE_PLATFORM = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean not null default false);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid,
  created_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)] $$;
grant usage on schema storage to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;
`;

export function migrationFiles() {
  const dir = path.join(ROOT, "migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => ({ name: f, sql: readFileSync(path.join(dir, f), "utf8") }));
}

/** SQL that loads every app template into form_templates. Committed as supabase/seed/form_templates.sql. */
export function templatesSeedSql() {
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const rows = TEMPLATES.map((t) => `  (${q(t.id)}, ${t.version}, ${q(t.name)}, ${q(JSON.stringify(t))}::jsonb)`);
  return [
    "-- Generated from src/lib/forms/templates by supabase/tests (UPDATE_SEED=1 npm run test:rls). Do not edit by hand.",
    "insert into public.form_templates (id, version, name, definition) values",
    rows.join(",\n"),
    "on conflict (id, version) do update set name = excluded.name, definition = excluded.definition;",
    "",
  ].join("\n");
}

export async function freshDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_PLATFORM);
  for (const m of migrationFiles()) {
    try {
      await db.exec(m.sql);
    } catch (e) {
      throw new Error(`${m.name}: ${(e as Error).message}`);
    }
  }
  await db.exec(templatesSeedSql());
  return db;
}

export const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Run a callback as a signed-in user (role authenticated + JWT sub), then drop back to the owner. */
export async function asUser<T>(db: PGlite, authId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [authId ?? ""]);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}
