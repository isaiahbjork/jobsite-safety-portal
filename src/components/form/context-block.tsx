"use client";

import type { FormContext } from "@/lib/data/types";
import { Icon } from "../icons";
import { fmtDateTime } from "../ui";
import { WeatherInline } from "../weather";

/** The values the system captured when the form started. Shown locked; nobody can edit them. */
export function ContextBlock({ ctx, wantGps, wantWeather, submittedAt }: { ctx: FormContext; wantGps: boolean; wantWeather: boolean; submittedAt?: string }) {
  const rows: [string, React.ReactNode][] = [
    [
      "Filled by",
      <>
        {ctx.employee.name} <span className="font-mono text-[13px] text-ink-3">#{ctx.employee.number}</span>
      </>,
    ],
    [
      "Project",
      <>
        <span className="font-mono text-[13px] text-accent-ink">{ctx.project.number}</span> {ctx.project.name}
      </>,
    ],
    ["Started", <span className="tnum">{fmtDateTime(ctx.startedAt)}</span>],
  ];
  if (submittedAt) rows.push(["Submitted", <span className="tnum">{fmtDateTime(submittedAt)}</span>]);
  if (wantGps)
    rows.push([
      "Location",
      ctx.gps ? (
        <span className="tnum">
          {ctx.gps.lat.toFixed(5)}, {ctx.gps.lng.toFixed(5)}
          <span className="text-ink-3">{ctx.gps.source === "device" ? (ctx.gps.accuracyM ? ` · ±${ctx.gps.accuracyM} m` : "") : " · project address (no GPS fix)"}</span>
        </span>
      ) : (
        <span className="skeleton inline-block h-4 w-36 align-middle" />
      ),
    ]);
  if (wantWeather) rows.push(["Weather", <WeatherInline w={ctx.weather} loading={!ctx.weather} />]);

  return (
    <section aria-label="Captured automatically" className="border-y border-hair py-4" data-testid="context-block">
      <div className="label-mono mb-3 flex items-center gap-1.5">
        <Icon name="locked" size={13} strokeWidth={2} /> Captured automatically
      </div>
      <dl className="grid gap-x-8 gap-y-2.5 text-[15px] sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex min-w-0 gap-3">
            <dt className="w-[78px] shrink-0 text-ink-3">{k}</dt>
            <dd className="min-w-0 font-medium text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
