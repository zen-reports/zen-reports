/// <reference types="node" />

import { test as base, expect, type Page } from '@playwright/test';
import { createCoverageReport } from './coverage-config';

const coverageEnabled = process.env.ZEN_UI_COVERAGE === '1';

const coverageCollector = coverageEnabled ? createCoverageReport() : null;

/**
 * Extended Playwright test fixture that collects V8 JS coverage when
 * `ZEN_UI_COVERAGE=1` is set.
 */
export const test = base.extend<{ autoCoverage: void }>({
  autoCoverage: [
    async ({ page }, use) => {
      if (coverageEnabled) {
        await page.coverage.startJSCoverage({ resetOnNavigation: false });
      }
      await use();
      if (coverageEnabled && coverageCollector) {
        const jsCoverage = await page.coverage.stopJSCoverage();
        await coverageCollector.add(jsCoverage);
      }
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Asserts that the dashboard page's document title is the runner-agnostic
 * brand title.
 *
 * @param page - Playwright page driving the dashboard.
 * @returns {Promise<void>} Resolves when the title matches.
 */
export async function expectDashboardTitle(page: Page): Promise<void> {
  await expect(page).toHaveTitle('Zen Reports — Test Results');
}
