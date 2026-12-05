import { defineConfig, devices } from "@playwright/test";

// Runs against the production static export (npm run build first), served under the Pages base path.
const PORT = 4393;
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}/jobsite-safety-portal/`,
    trace: "retain-on-failure",
    acceptDownloads: true,
    permissions: ["geolocation"],
    geolocation: { latitude: 39.7105, longitude: -104.8132 },
  },
  projects: [
    { name: "phone-390", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
    { name: "desktop-1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    // Safari on iPhone: the engine field crews actually use (IndexedDB, service worker, touch).
    { name: "iphone-webkit", use: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } } },
  ],
  webServer: { command: `node scripts/serve.mjs ${PORT}`, url: `http://localhost:${PORT}/jobsite-safety-portal/sign-in/`, reuseExistingServer: !process.env.CI },
});
