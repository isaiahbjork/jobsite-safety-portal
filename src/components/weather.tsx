"use client";

import type { WeatherReading } from "@/lib/data/types";
import { weatherKind } from "@/lib/weather-codes";
import { Icon } from "./icons";
import { fmtTime } from "./ui";

const KIND_ICON = { clear: "sun", partly: "partly", cloud: "cloud", fog: "fog", rain: "rain", snow: "snow", storm: "storm" } as const;

export function WeatherInline({ w, loading }: { w: WeatherReading | null; loading?: boolean }) {
  if (loading || !w) return <span className="skeleton inline-block h-4 w-40 align-middle" />;
  if (w.source === "unavailable")
    return (
      <span className="inline-flex items-center gap-1.5 text-ink-3">
        <Icon name="cloud-off" size={17} /> Weather unavailable offline
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-ink-2">
      <Icon name={KIND_ICON[weatherKind(w.code)]} size={18} className="text-ink" />
      <span className="tnum font-semibold text-ink">{w.tempF}°F</span>
      <span>{w.description}</span>
      {w.windMph !== null && <span className="whitespace-nowrap text-ink-3">wind {w.windMph} mph</span>}
      {w.source === "cached" && <span className="whitespace-nowrap text-ink-3">as of {fmtTime(w.observedAt)}</span>}
    </span>
  );
}

export function weatherIcon(code: number | null) {
  return KIND_ICON[weatherKind(code)];
}
