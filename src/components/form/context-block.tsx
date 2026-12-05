"use client";

import { useState } from "react";
import type { FormContext } from "@/lib/data/types";
import { Icon } from "../icons";
import { cx, fmtDateTime, fmtTime } from "../ui";
import { WeatherInline } from "../weather";

function where(ctx: FormContext) {
  if (!ctx.gps) return null;
  return ctx.gps.source === "device" ? `GPS fix${ctx.gps.accuracyM ? ` · ±${ctx.gps.accuracyM} m` : ""}` : "Project address (no GPS fix)";
}

/** The values the system captured when the form started. Shown locked; nobody can edit them. */
export function ContextBlock({
  ctx,
  wantGps,
  wantWeather,
  submittedAt,
  collapsible,
}: {
  ctx: FormContext;
  wantGps: boolean;
  wantWeather: boolean;
  submittedAt?: string;
  /** On a phone form, fold to one line so the first question is on screen. */
  collapsible?: boolean;
}) {
  const [open, setOpen] = useState(false);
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
        <span>
          {where(ctx)}
          <span className="tnum block text-[13px] font-normal text-ink-3">
            {ctx.gps.lat.toFixed(5)}, {ctx.gps.lng.toFixed(5)}
          </span>
        </span>
      ) : (
        <span className="skeleton inline-block h-4 w-36 align-middle" />
      ),
    ]);
  if (wantWeather) rows.push(["Weather", <WeatherInline w={ctx.weather} loading={!ctx.weather} />]);

  const summary = [ctx.project.number, fmtTime(ctx.startedAt), ctx.weather?.tempF != null ? `${ctx.weather.tempF}°F ${ctx.weather.description.toLowerCase()}` : null, ctx.gps ? (ctx.gps.source === "device" ? "GPS ✓" : "project location") : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <section aria-label="Captured automatically" className="border-y border-hair" data-testid="context-block">
      {collapsible && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-h-[52px] w-full items-center gap-2.5 py-2 text-left lg:hidden"
        >
          <Icon name="locked" size={16} strokeWidth={2} className="shrink-0 text-ink-3" />
          <span className="tnum min-w-0 flex-1 truncate text-[14.5px] text-ink-2">{summary}</span>
          <Icon name="chev-d" size={18} className={cx("shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
        </button>
      )}
      <div className={cx("py-4", collapsible && !open && "hidden lg:block", collapsible && open && "border-t border-hair lg:border-0")}>
        <div className="label-mono mb-3 flex items-center gap-1.5">
          <Icon name="locked" size={13} strokeWidth={2} /> Captured automatically · can’t be edited
        </div>
        <dl className="grid gap-x-8 gap-y-2.5 text-[15px] sm:grid-cols-2 xl:grid-cols-3">
          {rows.map(([k, v]) => (
            <div key={k} className="flex min-w-0 gap-3 sm:block">
              <dt className="w-[78px] shrink-0 text-ink-3 sm:mb-0.5 sm:w-auto sm:text-[13px]">{k}</dt>
              <dd className="min-w-0 font-medium text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
