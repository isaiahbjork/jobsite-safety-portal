import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: `${BASE}/`,
    name: "Halvard Field",
    short_name: "Halvard",
    description: "Safety forms, permits and records for Halvard Construction.",
    start_url: `${BASE}/home/`,
    scope: `${BASE}/`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#16181b",
    theme_color: "#f6f5f1",
    categories: ["business", "productivity"],
    icons: [
      { src: `${BASE}/icons/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${BASE}/icons/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${BASE}/icons/maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Daily Report", url: `${BASE}/forms/new/?t=daily-report`, icons: [{ src: `${BASE}/icons/icon-192.png`, sizes: "192x192" }] },
      { name: "Near Miss", url: `${BASE}/forms/new/?t=near-miss`, icons: [{ src: `${BASE}/icons/icon-192.png`, sizes: "192x192" }] },
    ],
  };
}
