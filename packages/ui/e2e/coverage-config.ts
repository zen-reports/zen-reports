/// <reference types="node" />

import MCR from 'monocart-coverage-reports';
import { resolve } from 'node:path';

/**
 * Creates a configured `monocart-coverage-reports` instance for Zen UI E2E tests.
 * @returns Configured `CoverageReport` instance targeting `packages/ui/coverage-e2e`.
 */
export function createCoverageReport() {
  return MCR({
    name: 'Zen UI E2E Coverage',
    outputDir: resolve(process.cwd(), 'coverage-e2e'),
    reports: ['v8', 'console-summary', ['json', { file: 'coverage-final.json' }]],
    entryFilter: (entry) => entry.url.includes('127.0.0.1') && entry.url.includes('/src/'),
    sourceFilter: (sourcePath) => sourcePath.includes('packages/ui/src/'),
  });
}
