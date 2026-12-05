import { describe, expect, it } from "vitest";
import { classifyError } from "@/lib/data/supabase/supabase-adapter";
import { NetworkError, RejectedError } from "@/lib/sync/engine";

// The outbox retries NetworkError and parks RejectedError for the person to fix. Getting this wrong
// either loses a form (retrying forever on a real refusal) or drops one (giving up on a dead zone).
describe("SupabaseAdapter error mapping", () => {
  it("treats dropped connections and server trouble as retryable", () => {
    expect(classifyError({ message: "TypeError: Failed to fetch" })).toBeInstanceOf(NetworkError);
    expect(classifyError({ message: "Load failed", name: "TypeError" })).toBeInstanceOf(NetworkError);
    expect(classifyError({ message: "upstream" }, 503)).toBeInstanceOf(NetworkError);
    expect(classifyError({ message: "slow down" }, 429)).toBeInstanceOf(NetworkError);
  });

  it("treats RLS and record-function refusals as final", () => {
    expect(classifyError({ message: "Project is closed", code: "PT403" }, 403)).toBeInstanceOf(RejectedError);
    const stale = classifyError({ message: "Sam Test revised this form after you opened it. Reopen it and try again.", code: "PT409" }, 409);
    expect(stale).toBeInstanceOf(RejectedError);
    expect(stale.message).toMatch(/revised this form/);
    expect(classifyError({ message: 'new row violates row-level security policy for table "x"', code: "42501" }, 403)).toBeInstanceOf(RejectedError);
  });
});
