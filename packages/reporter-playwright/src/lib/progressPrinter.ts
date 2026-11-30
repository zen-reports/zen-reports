/**
 * Console progress rendering for the Zen Reports.
 *
 * The implementation lives in `@zen-reports/zen-core` so both the Playwright
 * and Vitest reporters share the exact same terminal rendering behavior.
 * This module re-exports it to preserve the historical import path.
 */
export {
  ProgressPrinter,
  charDisplayWidth,
  displayWidth,
  truncateToDisplayWidth,
} from '@zen-reports/zen-core';
export type { ProgressMode, TestStatus } from '@zen-reports/zen-core';
