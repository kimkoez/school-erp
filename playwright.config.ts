import { defineConfig } from "@playwright/test";

/**
 * E2E against a running app (default http://localhost:3000) seeded with `pnpm db:seed:dev` and the dev users
 * (see README). Uses an installed Chrome if CHROME_PATH is set, otherwise Playwright's Chromium.
 */
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "e2e", testMatch: /.*\.spec\.ts/, dependencies: ["setup"] },
  ],
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
    screenshot: "only-on-failure",
  },
});
