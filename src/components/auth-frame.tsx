import type { ReactNode } from "react";
import { Mark, Wordmark } from "./icons";

/** Shared frame for sign-in and password reset: brand panel on desktop, clean column on phones. */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(420px,5fr)_7fr]">
      <aside className="relative hidden overflow-hidden bg-night text-[#f3f0e8] lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="flex items-center gap-3">
          <Mark size={34} />
          <span className="text-[19px] font-semibold tracking-[-0.02em]">Halvard Field</span>
        </div>
        <div className="max-w-[440px]">
          <p className="font-mono text-[11px] tracking-[0.14em] text-[#f3f0e8]/50 uppercase">Halvard Construction · Denver</p>
          <h1 className="mt-5 text-[44px] leading-[1.02] font-semibold tracking-[-0.035em]">
            Safety paperwork that works where the signal doesn’t.
          </h1>
          <dl className="mt-12 grid grid-cols-3 gap-6 border-t border-white/10 pt-6">
            {[
              ["11", "safety forms"],
              ["0 bars", "still saves"],
              ["1 tap", "PDF for the file"],
            ].map(([n, l]) => (
              <div key={l}>
                <dt className="text-[26px] font-semibold tracking-[-0.03em] text-white">{n}</dt>
                <dd className="mt-1 text-[13px] text-[#f3f0e8]/55">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="font-mono text-[11px] tracking-[0.1em] text-[#f3f0e8]/40 uppercase">Sample company · test data</p>
        <LevelLines />
      </aside>
      <main className="mx-auto flex w-full max-w-[520px] flex-col px-5 pt-[max(24px,var(--safe-top))] pb-10 lg:justify-center lg:px-10 lg:py-16">
        <div className="mb-10 lg:hidden">
          <Wordmark />
        </div>
        {children}
      </main>
    </div>
  );
}

/** Faint survey-grid linework behind the brand panel. */
function LevelLines() {
  return (
    <svg className="pointer-events-none absolute -right-24 -bottom-24 h-[520px] w-[520px] text-white/[0.06]" viewBox="0 0 520 520" aria-hidden="true">
      {Array.from({ length: 13 }, (_, i) => (
        <line key={`h${i}`} x1="0" x2="520" y1={i * 40} y2={i * 40} stroke="currentColor" />
      ))}
      {Array.from({ length: 13 }, (_, i) => (
        <line key={`v${i}`} y1="0" y2="520" x1={i * 40} x2={i * 40} stroke="currentColor" />
      ))}
      <rect x="160" y="236" width="200" height="48" rx="24" fill="none" stroke="#f2601d" strokeOpacity=".5" strokeWidth="2" />
      <rect x="236" y="248" width="48" height="24" rx="12" fill="#f2601d" fillOpacity=".35" />
    </svg>
  );
}
