"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { Icon } from "@/components/icons";
import { Button, FieldShell, LinkButton, Spinner } from "@/components/ui";
import { useApp } from "@/lib/app/store";

export default function NewPasswordPage() {
  const { adapter } = useApp();
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [state, setState] = useState<"checking" | "ok" | "expired" | "done">("checking");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!adapter) return;
    const t = new URLSearchParams(window.location.search).get("token");
    setToken(t);
    if (!t) return setState("expired");
    adapter.checkResetToken(t).then((r) => {
      if (r) {
        setEmail(r.email);
        setState("ok");
      } else setState("expired");
    });
  }, [adapter]);

  const mismatch = pw2.length > 0 && pw !== pw2;

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!adapter || !token) return;
    setError(null);
    setBusy(true);
    try {
      await adapter.completePasswordReset(token, pw);
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t update the password");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      {state === "checking" && (
        <div className="flex items-center gap-3 text-ink-3">
          <Spinner /> Checking your link…
        </div>
      )}
      {state === "expired" && (
        <div>
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.03em]">This link has expired</h1>
          <p className="mt-2 text-[16px] text-ink-3">Reset links work once, for 30 minutes. Ask for a new one.</p>
          <LinkButton href="/reset/" variant="primary" size="lg" className="mt-8">
            Send a new link
          </LinkButton>
        </div>
      )}
      {state === "ok" && (
        <>
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.03em]">Choose a new password</h1>
          <p className="mt-2 text-[16px] text-ink-3">
            For <span className="font-medium text-ink">{email}</span>
          </p>
          <form onSubmit={submit} className="mt-8 space-y-5">
            <FieldShell label="New password" htmlFor="pw" help="At least 8 characters.">
              <input id="pw" type="password" autoComplete="new-password" className="field" value={pw} onChange={(e) => setPw(e.target.value)} />
            </FieldShell>
            <FieldShell label="Confirm password" htmlFor="pw2" error={mismatch ? "Passwords don’t match" : null}>
              <input id="pw2" type="password" autoComplete="new-password" className="field" value={pw2} aria-invalid={mismatch || undefined} onChange={(e) => setPw2(e.target.value)} />
            </FieldShell>
            {error && (
              <p role="alert" className="flex items-center gap-2 text-[15px] font-medium text-bad">
                <Icon name="alert" size={18} /> {error}
              </p>
            )}
            <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={pw.length < 8 || pw !== pw2}>
              Update password
            </Button>
          </form>
        </>
      )}
      {state === "done" && (
        <div className="rise">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-ok-wash text-ok">
            <Icon name="check" size={24} strokeWidth={2.25} />
          </div>
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.03em]">Password updated</h1>
          <p className="mt-2 text-[16px] text-ink-3">Sign in with your new password.</p>
          <LinkButton href={`/sign-in/?email=${encodeURIComponent(email ?? "")}`} variant="primary" size="lg" className="mt-8">
            Sign in
          </LinkButton>
          <p className="mt-6 text-[14px] text-ink-4">
            <Link href="/sign-in/" className="underline underline-offset-4">
              Back to sign in
            </Link>
          </p>
        </div>
      )}
    </AuthFrame>
  );
}
