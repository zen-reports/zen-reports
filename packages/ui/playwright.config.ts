import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright end-to-end configuration for the Zen Reports dashboard (packages/ui).
 *
 * Two vite dev servers are started via `webServer`, each serving a committed
 * fixture directory through the `serveReportAssets` middleware in
 * `vite.config.ts` (`/report.json`, `/history.json`, `/api/runs/*`,
 * `/api/tests/*`, `/attachments/*`):
 * - `e2e/fixtures/fixture-report` (port 4499) — offline mode: report only.
 * - `e2e/fixtures/fixture-report-server` (port 4500) — server mode: report
 *   plus `history.json` and `history.db` for run-switching and history tests.
 *   Regenerate the latter with `node e2e/fixtures/fixture-report-server/generate-history-db.mjs`.
 *
 * Run from the package root (or the monorepo root) with:
 *   npm exec -w @zen-reports/zen-ui -- playwright test
 *
 * @returns The Playwright configuration for the Zen UI dashboard.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 4499 --strictPort',
      url: 'http://127.0.0.1:4499',
      // Resolved against the monorepo root by vite.config.ts (REPORT_DIR).
      env: {
        ZEN_REPORT_DIR: 'packages/ui/e2e/fixtures/fixture-report',
      },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 4500 --strictPort',
      url: 'http://127.0.0.1:4500',
      // Resolved against the monorepo root by vite.config.ts (REPORT_DIR).
      env: {
        ZEN_REPORT_DIR: 'packages/ui/e2e/fixtures/fixture-report-server',
      },
      reuseExistingServer: !process.env.CI,
    },
  ],
  projects: [
    {
      name: 'chromium',
      testMatch: /dashboard\.spec\.ts$/,
      use: { baseURL: 'http://127.0.0.1:4499', ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium-server',
      testMatch: /server-mode\.spec\.ts$/,
      use: { baseURL: 'http://127.0.0.1:4500', ...devices['Desktop Chrome'] },
    },
  ],
});
