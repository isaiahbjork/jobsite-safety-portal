"use client";

import { useEffect } from "react";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Registers the Workbox service worker that precaches the app shell (built by scripts/build-sw.mjs). */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register(`${BASE}/sw.js`, { scope: `${BASE}/` })
      .then((reg) => {
        // Ask for a background sync when the outbox has work (Chrome/Android; iOS falls back to online/visibility triggers).
        (window as unknown as { __swReg?: ServiceWorkerRegistration }).__swReg = reg;
      })
      .catch(() => {});
  }, []);
  return null;
}
