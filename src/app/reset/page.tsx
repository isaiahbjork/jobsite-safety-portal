"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { Icon, Mark } from "@/components/icons";
import { Button, FieldShell, fmtTime } from "@/components/ui";
import { useApp } from "@/lib/app/store";
import type { ResetEmail } from "@/lib/data/adapter";
import { BACKEND } from "@/lib/data";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export default function ResetPage() {
  const { adapter } = useApp();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [mail, setMail] = useState<ResetEmail | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const e = new URLSearchParams(window.location.search).get("email");
    if (e) setEmail(e);
  }, []);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!adapter) return;
    setBusy(true);
    const redirect = `${window.location.origin}${BASE}/reset/new/`;
    const preview = await adapter.requestPasswordReset(email, redirect);
    setMail(preview);
    setSent(true);
    setBusy(false);
  }

  return (
    <AuthFrame>
      <Link href="/sign-in/" className="mb-8 inline-flex items-center gap-1.5 text-[15px] font-medium text-ink-3 hover:text-ink">
        <Icon name="back" size={18} /> Sign in
      </Link>
      {!sent ? (
        <>
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.03em]">Reset your password</h1>
          <p className="mt-2 text-[16px] leading-relaxed text-ink-3">Enter your work email and we’ll send a link to set a new one.</p>
          <form onSubmit={submit} className="mt-8 space-y-5">
            <FieldShell label="Email" htmlFor="email">
              <input id="email" type="email" inputMode="email" autoComplete="username" className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
            </FieldShell>
            <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!email.includes("@")}>
              Send reset link
            </Button>
          </form>
        </>
      ) : (
        <div className="rise">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-ok-wash text-ok">
            <Icon name="mail" size={24} />
          </div>
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.03em]">Check your email</h1>
          <p className="mt-2 text-[16px] leading-relaxed text-ink-3">
            If <span className="font-medium text-ink">{email}</span> has an account, a reset link is on its way. It works for 30 minutes.
          </p>

          {BACKEND === "local" && (
            <section className="mt-10" aria-label="Email preview">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="label-mono">Inbox preview</h2>
                <span className="font-mono text-[11px] text-ink-4">test mode: mail shown here</span>
              </div>
              {mail ? (
                <article className="overflow-hidden rounded-[16px] bg-surface shadow-[0_0_0_1px_var(--color-hair)]">
                  <header className="hair-b space-y-1 px-5 py-4 text-[14px]">
                    <div className="flex justify-between gap-3">
                      <span className="font-semibold">Halvard Field</span>
                      <span className="tnum text-ink-4">{fmtTime(mail.sentAt)}</span>
                    </div>
                    <div className="text-ink-3">To: {mail.to}</div>
                    <div className="font-medium">{mail.subject}</div>
                  </header>
                  <div className="px-5 py-6">
                    <Mark size={28} />
                    {mail.body.split("\n\n").map((p, i) => (
                      <p key={i} className="mt-4 text-[15px] leading-relaxed text-ink-2">
                        {p}
                      </p>
                    ))}
                    <a
                      href={mail.link}
                      data-testid="reset-link"
                      className="press mt-6 inline-flex h-12 items-center rounded-[12px] bg-ink px-5 text-[15.5px] font-semibold text-white"
                    >
                      Set a new password
                    </a>
                  </div>
                </article>
              ) : (
                <p className="rounded-[14px] px-5 py-4 text-[15px] text-ink-3 shadow-[0_0_0_1px_var(--color-hair)]">
                  No account uses that address, so nothing was sent. Try one of the test accounts, e.g. marcus.reyes@halvard.test.
                </p>
              )}
            </section>
          )}
          <Button variant="ghost" className="mt-6 -ml-3" onClick={() => setSent(false)}>
            Use a different email
          </Button>
        </div>
      )}
    </AuthFrame>
  );
}
