// Picks the backend. With NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY set at build
// time the app talks to Supabase; otherwise it runs on the in-browser LocalAdapter with test data.

import type { DataAdapter } from "./adapter";

let adapter: Promise<DataAdapter> | null = null;

export const BACKEND: "supabase" | "local" =
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ? "supabase" : "local";

export function getAdapter(): Promise<DataAdapter> {
  adapter ??=
    BACKEND === "supabase"
      ? import("./supabase/supabase-adapter").then(
          (m) => new m.SupabaseAdapter(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
        )
      : import("./local/local-adapter").then((m) => new m.LocalAdapter());
  return adapter;
}
