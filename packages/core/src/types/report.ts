import type { CoverageConfig } from './coverage.js';
import type { HistoryConfig } from './history.js';
import type { AttachmentNotice } from './notifications.js';
/**
 * Default label recorded for a run's target environment when neither the
 * `ZEN_REPORT_ENV` environment variable nor the `testEnvironment` option is set.
 */
export const DEFAULT_TEST_ENVIRONMENT = 'Not configured';

export interface TestError {
  name: string;
  message: string;
  stack: string;
  location: Location | null;
  snippet: string;
  cause: TestError | null;
}

export interface TestStep {
  title: string;
  subtitle?: string;
  location?: Location | null;
  snippet?: string;
  params?: Record<string, unknown>;
  duration: number;
  status: 'passed' | 'failed' | 'skipped' | 'timedOut' | 'interrupted';
  annotations: Annotation[];
  attachments: Attachment[];
  error: TestError | null;
  subSteps?: TestStep[];
}

export interface TestCase {
  title: string;
  parent: string;
  project: string;
  fileName: string;
  status: 'passed' | 'failed' | 'skipped' | 'timedOut' | 'interrupted';
  duration: number;
  steps?: TestStep[];
  errors?: TestError[];
  stdout?: string[];
  stderr?: string[];
  annotations?: Annotation[];
  attachments?: Attachment[];
  tags?: string[];
  describePath?: string[];
  attempts?: number;
  failedAttempts?: FailedAttempt[];
}

export interface TestSuite {
  title: string;
  cases: TestCase[];
  subSuites?: TestSuite[];
}

export interface ResultSummary {
  total: number;
  passed: number;
  flaky?: number;
  failed: number;
  skipped: number;
  timedOut: number;
  interrupted?: number;
  startTime: string;
  endTime: string;
  duration: number;
  totalSequentialDuration?: number;
  numberOfProjects: number;
  workers?: number;
  playwrightVersion?: string;
  vitestVersion?: string;
  osName?: string;
  gitBranch?: string;
  gitCommit?: string;
  gitCommitFull?: string;
  /** Where the run was executed ('ci' or 'local'). */
  executionEnvironment?: string;
  /** Target environment under test (e.g. 'staging', 'production'); 'Not configured' when unset. */
  testEnvironment?: string;
}

export interface TestRun {
  summary: ResultSummary;
  suites: TestSuite[];
  projectName?: string;
  testRunName?: string;
  rawTestRunName?: string;
  executorName?: string;
  executorEmail?: string;
  theme?: string;
  isCustomTheme?: boolean;
  darkMode?: 'system' | 'light' | 'dark';
  isCustomDarkMode?: boolean;
  /** The test runner that generated this report. */
  runner?: 'playwright' | 'vitest';
  enableHistory?: 'auto' | boolean;
  history?: HistoryConfig;
  minimalReport?: boolean;
  outputDir?: string;
  isCustomOutputDir?: boolean;
  singleSummaryFile?: boolean;
  openAutomatically?: 'always' | 'never' | 'on-failure-only';
  configWarnings?: string[];
  systemNotices?: string[];
  /** Structured per-attachment upload notices captured during remote ingestion. */
  attachmentNotices?: AttachmentNotice[];
}

export interface ReportData {
  testRun: TestRun;
}

export interface Annotation {
  type: string;
  description: string | null;
  location: Location | null;
}

export interface Attachment {
  name: string;
  contentType: string;
  path: string | null;
  body?: string | null;
}

export interface Location {
  file: string;
  line: number;
  column: number;
}

export interface FailedAttempt {
  status: 'failed' | 'timedOut' | 'interrupted';
  duration: number;
  error: TestError | null;
  /** Full execution details of this attempt, so it can be rendered like the final attempt. */
  steps?: TestStep[];
  stdout?: string[];
  stderr?: string[];
  attachments?: Attachment[];
}

export interface ReporterConfig {
  outputDir?: string;
  packageManager?: string;
  projectName?: string;
  testRunName?: string;
  /**
   * Target environment label for this run (e.g. 'staging', 'prod').
   * The `ZEN_REPORT_ENV` environment variable takes precedence when set;
   * otherwise this option applies, falling back to 'Not configured'.
   */
  testEnvironment?: string;
  singleSummaryFile?: boolean;
  theme?: string;
  darkMode?: 'system' | 'light' | 'dark' | boolean;
  enableHistory?: 'auto' | boolean;
  history?: HistoryConfig;
  minimalReport?: boolean;
  openAutomatically?: 'always' | 'never' | 'on-failure-only';
  systemNotices?: string[];
  coverage?: CoverageConfig;
}
