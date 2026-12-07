import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright end-to-end configuration for the Zen Reports dashboard (packages/ui).
 *
 * The vite dev server is started via `webServer` and serves the committed fixture
 * report data in `e2e/fixtures/fixture-report` through the `serveReportAssets`
 * middleware in `vite.config.ts` (`/report.json`, `/history.json`, `/api/runs/*`,
 * `/api/tests/*`, `/attachments/*`).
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
    baseURL: 'http://127.0.0.1:4499',
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4499 --strictPort',
    url: 'http://127.0.0.1:4499',
    // Resolved against the monorepo root by vite.config.ts (REPORT_DIR).
    env: {
      ZEN_REPORT_DIR: 'packages/ui/e2e/fixtures/fixture-report',
    },
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
