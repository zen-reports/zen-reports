/// <reference types="node" />

import { createCoverageReport } from './coverage-config';

/**
 * Playwright global teardown that finalizes the E2E V8 coverage report
 * when `ZEN_UI_COVERAGE=1` is set.
 *
 * @returns {Promise<void>} Resolves once the coverage report is generated.
 */
export default async function globalTeardown(): Promise<void> {
  if (process.env.ZEN_UI_COVERAGE !== '1') {
    return;
  }

  const collector = createCoverageReport();
  await collector.generate();
}
