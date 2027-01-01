import type { CoverageConfig } from './coverage.js';
import type { HistoryConfig } from './history.js';

/**
 * User-facing Zen Reports configuration options shared by all integrations.
 *
 * This is the canonical shape accepted inline in a test runner's reporter
 * configuration and in an auto-discovered `zen.config.ts` / `zen.config.js` file.
 * Every field is optional; omitted fields
 * fall back to built-in defaults during resolution.
 */
export interface ZenReporterOptions {
  /** Output directory for the generated report. Defaults to `zen-report`. */
  outputDir?: string;
  /** Project name displayed in the report. */
  projectName?: string;
  /** Run name pattern displayed in the report header. Supports `#{N}` for run number. */
  testRunName?: string;
  /** Target environment under test (e.g. 'staging', 'prod'). */
  testEnvironment?: string;
  /** Whether to generate a single combined summary file. */
  singleSummaryFile?: boolean;
  /** Generates a lean report: disables history tracking and suppresses analytical charts in the dashboard. */
  minimalReport?: boolean;
  /** Theme name to use in the report UI (e.g. 'Bamboo', 'Olive'). */
  theme?: string;
  /** Dark mode preference. Accepts boolean or 'system' | 'light' | 'dark'. */
  darkMode?: boolean | 'system' | 'light' | 'dark';
  /** Whether to persist run history. Defaults to 'auto'. */
  enableHistory?: 'auto' | boolean;
  /** Local or remote history configuration. */
  history?: HistoryConfig;
  /** Console progress printing style. */
  consoleProgress?: 'auto' | 'line' | 'dot' | boolean;
  /** Whether to open the report automatically after the run. */
  openAutomatically?: 'always' | 'never' | 'on-failure-only';
  /** System-level notices shown in the report header. */
  systemNotices?: string[];
  /** Whether to write a JSONL error log file in `outputDir` when errors occur. Defaults to `true`. */
  errorLog?: boolean;
  /** Optional code coverage configuration for collection, formatting, and history upload. */
  coverage?: CoverageConfig;
}
