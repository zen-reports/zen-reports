/// <reference types="node" />

import { resolve } from 'node:path';
import {
  createPlaywrightCoverageCollector,
  type PlaywrightCoverageCollector,
} from '@zen-reports/zen-coverage/playwright';

/**
 * Creates a configured `@zen-reports/zen-coverage` Playwright collector for Zen UI E2E tests.
 *
 * @returns Configured `PlaywrightCoverageCollector` targeting `packages/ui/coverage-e2e`.
 */
export function createCoverageReport(): PlaywrightCoverageCollector {
  return createPlaywrightCoverageCollector({
    name: 'Zen UI E2E Coverage',
    outputDir: resolve(process.cwd(), 'coverage-e2e'),
    formats: ['cli', 'html', 'json'],
    entryFilter: (entry) => entry.url.includes('127.0.0.1') && entry.url.includes('/src/'),
    sourceFilter: (sourcePath) => sourcePath.includes('packages/ui/src/'),
  });
}
