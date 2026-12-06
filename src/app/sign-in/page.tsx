"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { Icon } from "@/components/icons";
import { Button, FieldShell, Spinner, cx } from "@/components/ui";
import { ROLE_LABEL, initials } from "@/lib/access";
import { useApp } from "@/lib/app/store";
import { BACKEND } from "@/lib/data";
import { EMPLOYEES, TEST_PASSWORD, TEST_USERS } from "@/lib/data/seed-directory";

export default function SignInPage() {
  const { adapter, signedIn, status } = useApp();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Which field the message is about: an empty email outlines the email, a wrong password the password.
  const [errorOn, setErrorOn] = useState<"email" | "password" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (status === "ready") router.replace("/home/");
  }, [status, router]);

  useEffect(() => {
    const e = new URLSearchParams(window.location.search).get("email");
    if (e) setEmail(e);
  }, []);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!adapter) return;
    if (!email.trim() || !password) {
      const on = !email.trim() ? "email" : "password";
      setError(on === "email" ? "Enter your work email." : "Enter your password.");
      setErrorOn(on);
      document.getElementById(on)?.focus();
      return;
    }
    setError(null);
    setErrorOn(null);
    setBusy("form");
    try {
      const me = await adapter.signIn(email, password);
      await signedIn(me);
      router.replace("/home/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t sign in");
      setErrorOn("password");
      setBusy(null);
    }
  }

  async function pick(employeeId: string) {
    if (!adapter) return;
    setBusy(employeeId);
    try {
      const me = await adapter.signInAs(employeeId);
      await signedIn(me);
      router.replace("/home/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t sign in");
      setBusy(null);
    }
  }

  return (
    <AuthFrame>
      <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.03em]">Sign in</h1>
      <p className="mt-2 text-[16px] text-ink-3">Use your Halvard work email.</p>

      <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
        <FieldShell label="Email" htmlFor="email">
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            className="field"
            placeholder="name@halvard.test"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={errorOn === "email" || undefined}
            aria-describedby={errorOn === "email" ? "signin-error" : undefined}
          />
        </FieldShell>
        <FieldShell
          label="Password"
          htmlFor="password"
        >
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            className="field"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={errorOn === "password" || undefined}
            aria-describedby={errorOn === "password" ? "signin-error" : undefined}
          />
        </FieldShell>
        <div className="-mt-2 flex justify-end">
            <Link href={`/reset/${email ? `?email=${encodeURIComponent(email)}` : ""}`} className="inline-flex h-11 items-center text-[14px] font-medium text-ink-3 underline-offset-4 hover:text-ink hover:underline">
              Forgot password?
            </Link>
        </div>
        {error && (
          <p role="alert" id="signin-error" className="flex items-center gap-2 text-[15px] font-medium text-bad">
            <Icon name="alert" size={18} /> {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" block loading={busy === "form"} disabled={!adapter}>
          Sign in
        </Button>
      </form>

      {BACKEND === "local" && (
        <section className="mt-12" aria-labelledby="test-accounts">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="test-accounts" className="label-mono">
              Test accounts · one per role
            </h2>
            <span className="font-mono text-[11px] text-ink-4">pw: {TEST_PASSWORD}</span>
          </div>
          <p className="mt-2 text-[14.5px] leading-relaxed text-ink-3">
            Sample company with test data. Pick a role to see how the dashboard, projects and records change.
          </p>
          <ul className="mt-4 border-t border-hair">
            {TEST_USERS.map(({ role, employeeId }) => {
              const e = EMPLOYEES.find((x) => x.id === employeeId)!;
              return (
                <li key={role} className="border-b border-hair">
                  <button
                    type="button"
                    onClick={() => pick(employeeId)}
                    disabled={!!busy || !adapter}
                    data-testid={`as-${role}`}
                    className="group flex min-h-[64px] w-full items-center gap-3.5 py-2.5 text-left transition-colors hover:bg-ink/[0.025] disabled:opacity-60"
                  >
                    <span
                      className={cx(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-mono text-[12.5px] font-semibold",
                        role === "foreman" ? "bg-accent text-ink" : "bg-ink/[0.07] text-ink-2",
                      )}
                    >
                      {initials(e)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-semibold tracking-[-0.01em]">{ROLE_LABEL[role]}</span>
                      <span className="block truncate text-[14px] text-ink-3">
                        {e.firstName} {e.lastName}
                        {e.roles.length > 1 && <span className="text-ink-4"> · also {e.roles.filter((r) => r !== role).map((r) => ROLE_LABEL[r]).join(", ")}</span>}
                      </span>
                    </span>
                    {busy === employeeId ? <Spinner /> : <Icon name="chev-r" size={20} className="text-ink-4 transition-transform group-hover:translate-x-0.5" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </AuthFrame>
  );
}
