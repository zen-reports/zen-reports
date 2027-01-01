import type { CoverageConfig, HistoryConfig } from '@zen-reports/zen-core';

/**
 * Fully resolved reporter configuration shared by all Zen Reports integrations.
 */
export interface ReporterConfig {
  outputDir: string;
  isCustomOutputDir?: boolean;
  packageManager: string;
  projectName: string;
  testRunName: string;
  rawTestRunName?: string;
  /**
   * Resolved target environment under test for this run (e.g. 'staging', 'prod').
   * Precedence: `ZEN_REPORT_ENV` env var, then the `testEnvironment` option,
   * then the 'Not configured' default. Always defined.
   */
  testEnvironment: string;
  executorName?: string;
  executorEmail?: string;
  singleSummaryFile?: boolean;
  theme?: string;
  isCustomTheme?: boolean;
  darkMode: 'system' | 'light' | 'dark';
  isCustomDarkMode?: boolean;
  enableHistory: 'auto' | boolean;
  history?: HistoryConfig;
  minimalReport?: boolean;
  consoleProgress: 'auto' | 'line' | 'dot' | boolean;
  openAutomatically: 'always' | 'never' | 'on-failure-only';
  configWarnings?: string[];
  /**
   * Fatal configuration errors that make history ingestion impossible (e.g. remote
   * mode without an explicit `projectId` or API key). Reporters print these at
   * startup and throw, so the run fails fast instead of completing the tests and
   * failing ingestion at the end.
   * Only populated when history ingestion is enabled; a disabled `enableHistory`
   * (e.g. `minimalReport: true`) suppresses these errors, since ingestion would
   * not run anyway.
   */
  configErrors?: string[];
  systemNotices?: string[];
  /** Whether JSONL error logging to `outputDir` is enabled. */
  errorLog: boolean;
  /** Optional code coverage configuration. */
  coverage?: CoverageConfig;
}
