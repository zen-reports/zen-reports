/**
 * Vitest browser-mode configuration for validating the ZenVitestReporter.
 *
 * Runs only `tests/browser-mode.spec.ts` inside a real browser (Playwright
 * Chromium provider) with the reporter pointed at an isolated
 * `zen-report-browser` output directory so the main `zen-report` history is
 * never touched.
 */
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from './src/lib/reporter.ts';

export default defineConfig({
  test: {
    include: ['tests/browser-mode.spec.ts'],
    browser: {
      enabled: true,
      provider: playwright(),
      instances: [
        {
          browser: 'chromium',
          headless: true,
        },
      ],
    },
    testTimeout: 30_000,
    reporters: [
      'default',
      new ZenVitestReporter({
        outputDir: 'zen-report-browser',
        projectName: 'zen-reporter-vitest (browser mode)',
        testRunName: 'Browser Mode Validation #{N}',
        enableHistory: false,
      }),
    ],
  },
});
