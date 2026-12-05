// Halvard Field icon set. Drawn on a 24 grid, 1.75 stroke, square-ish terminals,
// with a few trade-specific glyphs (crane hook, LOTO tag, level vial) the stock sets don't have.

import type { SVGProps } from "react";

const P: Record<string, string> = {
  home: "M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z",
  forms: "M8.5 4.5h7M9 3h6v3H9zM6 4.5H5v16h14v-16h-1M8.5 11h7M8.5 14.5h7M8.5 18h4",
  library: "M5 4.5h4.5v15H5zM9.5 6.5h4.5v13H9.5zM14.8 6.9l4.2-1.1 3 13-4.3 1.1z",
  records: "M4 5h16v4H4zM5 9v10h14V9M9.5 12.5h5",
  calendar: "M4 6h16v14H4zM4 10h16M8.5 3.5v4M15.5 3.5v4",
  admin: "M4 7h9M17 7h3M4 17h3M11 17h9M13 4.5v5M7 14.5v5",
  person: "M12 12a3.75 3.75 0 1 0 0-7.5A3.75 3.75 0 0 0 12 12ZM4.5 20.5c.8-3.9 3.9-6 7.5-6s6.7 2.1 7.5 6",
  people: "M9 11.5a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5ZM2.75 19.5c.7-3.3 3.2-5 6.25-5s5.55 1.7 6.25 5M15.5 5.2a3.25 3.25 0 0 1 0 6.1M17.5 14.7c1.9.6 3.3 2.2 3.75 4.8",
  daily: "M8.5 4.5h7M9 3h6v3H9zM6 4.5H5v16h14v-16h-1M12 16.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM12 9.5v-.5M12 19v-.5M8.5 14h.5M15 14h.5",
  toolbox: "M3.5 9h17v10.5h-17zM8.5 9V6.5c0-.8.7-1.5 1.5-1.5h4c.8 0 1.5.7 1.5 1.5V9M3.5 13.5h17M10.5 12v3M13.5 12v3",
  inspection: "M8.5 4.5h7M9 3h6v3H9zM6 4.5H5v16h5M18 4.5h1v6M15.5 19.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM18 18l2.5 2.5M8.5 11h4M8.5 14.5h2",
  jha: "M4 5.5h2M4 12h2M4 18.5h2M9 5.5h11M9 12h11M9 18.5h6",
  ptp: "M4.5 6.5l1.5 1.5 3-3M4.5 13l1.5 1.5 3-3M4.5 19.5l1.5 1.5 3-3M12 6.5h8M12 13h8M12 19.5h5",
  crane: "M5 21V5.5M5 5.5h15M5 5.5 9 3h1.5M8.5 5.5 5 9M8.5 5.5 12 9M12 5.5 8.5 9M17 5.5V10M15.2 10h3.6v1.6a1.8 1.8 0 0 1-3.6 0M17 13.4c0 2.2 1.4 3 2.6 2.4M3 21h5",
  flame: "M12 21c3.6 0 6-2.3 6-5.7 0-3.6-2.6-5.6-3.8-9.3-.3 2.1-1.4 3.3-2.6 3.9.1-2.4-.9-4.9-3.1-6.4.4 3.4-1.6 5.6-2.8 7.4A6.3 6.3 0 0 0 6 15.3C6 18.7 8.4 21 12 21ZM12 21c-1.5 0-2.6-1-2.6-2.5 0-1.7 1.6-2.4 2.3-4 .9 1.3 2.9 2.2 2.9 4 0 1.5-1.1 2.5-2.6 2.5Z",
  lock: "M5.5 11h11v9.5h-11zM8 11V8a3 3 0 0 1 6 0v3M11 14.5v2.5M16.5 15h2.5l1.5 1.5v3h-4",
  badge: "M4 6h16v13H4zM9.5 3.5h5V6h-5zM9 13.25a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 16.5c.5-1.5 1.6-2.25 3-2.25s2.5.75 3 2.25M14.5 10.5h3M14.5 13.5h3",
  incident: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7.5v9M7.5 12h9",
  nearmiss: "M12 4 21 19.5H3zM12 10v4.5M12 17.2v.1",
  "cloud-check": "M7 18.5h10.5a3.75 3.75 0 0 0 .4-7.48A5.5 5.5 0 0 0 7.2 9.7 4.4 4.4 0 0 0 7 18.5ZM9.5 14l2 2 3.5-3.5",
  "cloud-up": "M7 18.5h10.5a3.75 3.75 0 0 0 .4-7.48A5.5 5.5 0 0 0 7.2 9.7 4.4 4.4 0 0 0 7 18.5ZM12 16.5v-5M9.8 13.5 12 11.3l2.2 2.2",
  "cloud-off": "M7 18.5h10.5M19.9 17a3.75 3.75 0 0 0-2-6A5.5 5.5 0 0 0 10 6.7M7.2 9.7A4.4 4.4 0 0 0 7 18.5M4 4l16 16",
  device: "M7 3h10v18H7zM10.5 18h3",
  alert: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7.5v5.5M12 16.2v.1",
  check: "M5 12.5 10 17.5 19 7",
  "chev-r": "M9.5 5.5 16 12l-6.5 6.5",
  "chev-l": "M14.5 5.5 8 12l6.5 6.5",
  "chev-d": "M5.5 9.5 12 16l6.5-6.5",
  "chev-u": "M5.5 14.5 12 8l6.5 6.5",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  camera: "M3.5 8h4l1.6-2.5h5.8L16.5 8h4v11.5h-17zM12 16.5a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5Z",
  clip: "M19 11.5 12.3 18.2a4.6 4.6 0 0 1-6.5-6.5l7.1-7.1a3.1 3.1 0 0 1 4.4 4.4l-6.9 6.9a1.5 1.5 0 0 1-2.2-2.2l6.2-6.2",
  pen: "M4 20h4.2L19 9.2a2.1 2.1 0 0 0 0-3L17.8 5a2.1 2.1 0 0 0-3 0L4 15.8zM13.5 6.5l4 4",
  sign: "M3 17.5c2-3.5 3.4-6.5 5-6.5 2.2 0-1.8 6.6.6 6.6 1.8 0 3.1-3.9 4.4-3.9 1.2 0 .3 2.9 1.6 2.9.8 0 1.6-1 2.4-1.6M3 20.5h18",
  pin: "M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11ZM12 12.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5Z",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
  partly: "M8.5 10.5a3 3 0 0 1 5.5-1.9M8.5 3v1.5M3 8.5h1.5M4.6 4.6l1 1M12.4 4.6l-1 1M8 19.5h9.5a3.25 3.25 0 0 0 .3-6.5 4.75 4.75 0 0 0-9.2-.8A3.65 3.65 0 0 0 8 19.5Z",
  cloud: "M7 18.5h10.5a3.75 3.75 0 0 0 .4-7.48A5.5 5.5 0 0 0 7.2 9.7 4.4 4.4 0 0 0 7 18.5Z",
  snow: "M7 15.5h10.5a3.75 3.75 0 0 0 .4-7.48A5.5 5.5 0 0 0 7.2 6.7 4.4 4.4 0 0 0 7 15.5ZM8.5 19v.1M12 20.5v.1M15.5 19v.1",
  rain: "M7 15.5h10.5a3.75 3.75 0 0 0 .4-7.48A5.5 5.5 0 0 0 7.2 6.7 4.4 4.4 0 0 0 7 15.5ZM9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5",
  fog: "M4 9h16M6 13h12M4 17h16",
  storm: "M7 15.5h10.5a3.75 3.75 0 0 0 .4-7.48A5.5 5.5 0 0 0 7.2 6.7 4.4 4.4 0 0 0 7 15.5ZM12.5 15.5l-2 3.5h3l-2 3",
  wind: "M3 9h11.5a2.5 2.5 0 1 0-2.5-2.5M3 15h15.5a2.5 2.5 0 1 1-2.5 2.5M3 12h8",
  search: "M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM15.5 15.5l5 5",
  filter: "M4 6h16M7 12h10M10 18h4",
  download: "M12 4v11M7 10.5l5 5 5-5M5 19.5h14",
  archive: "M4 4.5h16v4H4zM5.5 8.5v11h13v-11M10 12h4",
  history: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4M12 8v4.5l3 2",
  trash: "M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 13h9.2l.9-13M10.5 11v5.5M13.5 11v5.5",
  edit: "M4 20h4.2L19 9.2a2.1 2.1 0 0 0 0-3L17.8 5a2.1 2.1 0 0 0-3 0L4 15.8z",
  upload: "M12 15.5V4.5M7 9.5l5-5 5 5M5 19.5h14",
  swap: "M7 4.5 3.5 8 7 11.5M3.5 8h13M17 12.5l3.5 3.5-3.5 3.5M20.5 16h-13",
  building: "M4 20.5h16M6 20.5V4h8v16.5M14 9h4v11.5M9 7.5h2M9 11h2M9 14.5h2",
  map: "M3.5 6.5 9 4l6 2.5 5.5-2.5v13.5L15 20l-6-2.5-5.5 2.5zM9 4v13.5M15 6.5V20",
  phone: "M5 3.5h4l1.5 4.5-2.5 1.5a11 11 0 0 0 6 6l1.5-2.5 4.5 1.5v4a2 2 0 0 1-2 2A16.5 16.5 0 0 1 3 5.5a2 2 0 0 1 2-2Z",
  mail: "M3.5 5.5h17v13h-17zM3.5 6l8.5 7 8.5-7",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  locked: "M6 11h12v9.5H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  external: "M14 4h6v6M20 4l-9 9M18 13.5V20H4V6h6.5",
  dots: "M5.5 12h.1M12 12h.1M18.5 12h.1",
  signout: "M14.5 4H5v16h9.5M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5",
  refresh: "M20 12a8 8 0 0 1-14.5 4.6M4 12a8 8 0 0 1 14.5-4.6M18.5 3.5v4h-4M5.5 20.5v-4h4",
  grip: "M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1",
  file: "M6 3.5h8l4 4v13H6zM14 3.5V8h4",
  pdf: "M6 3.5h8l4 4v13H6zM14 3.5V8h4M8.5 16.5v-4h1.2a1.2 1.2 0 0 1 0 2.4H8.5M12.5 16.5v-4h.8a2 2 0 0 1 0 4zM16.5 12.5h-1.5v4M15 14.5h1.3",
  install: "M7 3h10v18H7zM12 7.5v6M9.5 11l2.5 2.5 2.5-2.5M10.5 18h3",
  share: "M12 3.5v11M8 7.5l4-4 4 4M5.5 11v9.5h13V11",
  timer: "M12 21a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM12 9.5v4l2.5 1.5M9.5 3h5",
  hardhat: "M3 17.5h18M4.5 17.5v-2a7.5 7.5 0 0 1 15 0v2M10 8.3V5.5h4v2.8M8 9.2 9 13M16 9.2 15 13",
  level: "M2.5 9h19v6h-19zM10 9v6M14 9v6M11 12h2",
  list: "M8.5 6h12M8.5 12h12M8.5 18h12M4 6h.1M4 12h.1M4 18h.1",
  sort: "M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5",
  wifi: "M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0M12 19.5v.1",
  arrow: "M4.5 12h15M14 6.5l5.5 5.5-5.5 5.5",
  back: "M19.5 12h-15M10 6.5 4.5 12l5.5 5.5",
  image: "M3.5 5h17v14h-17zM3.5 15.5l5-4.5 4 3.5 2.5-2 5.5 4.5M15.5 9.5v.1",
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 24, strokeWidth = 1.75, ...rest }: { name: IconName | string; size?: number; strokeWidth?: number } & SVGProps<SVGSVGElement>) {
  const d = P[name] ?? P.file;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={d} />
    </svg>
  );
}

/** The Halvard mark: an H whose crossbar is a level vial. */
export function Mark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" className={className} aria-hidden="true">
      <rect width="512" height="512" rx="112" fill="#16181B" />
      <rect x="132" y="120" width="70" height="272" rx="8" fill="#F3F0E8" />
      <rect x="310" y="120" width="70" height="272" rx="8" fill="#F3F0E8" />
      <rect x="104" y="222" width="304" height="68" rx="34" fill="#F2601D" />
      <rect x="221" y="238" width="70" height="36" rx="18" fill="#16181B" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <Mark size={26} />
      <span className="flex items-baseline gap-1.5">
        <span className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Halvard</span>
        <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-ink-3">Field</span>
      </span>
    </span>
  );
}
