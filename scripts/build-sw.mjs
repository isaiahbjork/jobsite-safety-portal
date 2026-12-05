// Builds out/sw.js with Workbox after `next build`. Precaches the whole static export so the
// app opens and every form works with no signal. ping.txt is never cached: the LocalAdapter
// uses it to tell real connectivity from a cached response.
import { generateSW } from "workbox-build";

const base = process.env.BASE_PATH ?? "/jobsite-safety-portal";

const { count, size, warnings } = await generateSW({
  globDirectory: "out",
  globPatterns: ["**/*.{html,js,css,woff2,png,svg,webmanifest,pdf,txt,json}"],
  globIgnores: ["sw.js", "workbox-*.js", "ping.txt", "splash/**"],
  swDest: "out/sw.js",
  modifyURLPrefix: { "": `${base}/` },
  directoryIndex: "index.html",
  ignoreURLParametersMatching: [/.*/],
  navigateFallback: `${base}/home/index.html`,
  navigateFallbackDenylist: [/\/ping\.txt/],
  cleanupOutdatedCaches: true,
  clientsClaim: true,
  skipWaiting: true,
  maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
  runtimeCaching: [
    { urlPattern: ({ url }) => url.pathname.endsWith("/ping.txt"), handler: "NetworkOnly" },
    { urlPattern: ({ url }) => url.pathname.includes("/splash/"), handler: "CacheFirst", options: { cacheName: "splash" } },
    {
      urlPattern: ({ url }) => url.hostname === "api.open-meteo.com",
      handler: "NetworkFirst",
      options: { cacheName: "weather", networkTimeoutSeconds: 5, expiration: { maxEntries: 40, maxAgeSeconds: 6 * 3600 } },
    },
  ],
});
for (const w of warnings) console.warn(w);
console.log(`sw.js: precached ${count} files, ${(size / 1024).toFixed(0)} KB`);
