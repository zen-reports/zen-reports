// Run-history data (computed by `zr history report`; snake_case fields
// deliberately match the JSONL/SQL column names)

export interface HistoryRun {
  project_id?: string;
  run_id: string;
  run_name: string;
  started_at: string;
  run_duration_ms: number;
  run_sequential_duration_ms?: number | null;
  run_workers?: number;
  run_files?: number;
  run_total: number;
  run_passed: number;
  run_flaky?: number;
  run_failed: number;
  run_skipped: number;
  run_timed_out: number;
  run_interrupted: number;
  pass_rate: number | null;
  project_durations?: Record<string, number>;
  step_categories?: Record<string, number>;
  git_branch?: string;
  executor_name?: string;
  executor_email?: string;
  git_commit?: string;
  git_commit_full?: string;
  runner_version?: string;
  runner?: string;
  os_name?: string;
  execution_environment?: string;
  test_environment?: string;
}

/** Optional filter criteria for querying historical runs. */
export interface HistoryFilterOptions {
  projectId?: string;
  executionEnvironment?: string;
  testEnvironment?: string;
}

/**
 * Normalizes a legacy string `projectId` or a `HistoryFilterOptions` object into a `HistoryFilterOptions` object.
 *
 * @param projectIdOrFilters - Optional project ID string or filter options object.
 * @returns Normalized filter options object.
 */
export function normalizeHistoryFilters(
  projectIdOrFilters?: string | HistoryFilterOptions
): HistoryFilterOptions {
  return typeof projectIdOrFilters === 'string'
    ? { projectId: projectIdOrFilters }
    : (projectIdOrFilters ?? {});
}

/** Summary entry returned by `GET /api/v1/projects`. */
export interface RemoteProjectSummary {
  projectId: string;
  projectName: string;
  runCount: number;
  lastRunAt: string;
  lastRunStatus: 'passed' | 'failed' | 'skipped';
}

export interface HistoryFlakyRow {
  suite: string;
  file: string;
  title: string;
  project: string;
  failed_runs: number;
  passed_runs: number;
  recovered_by_retry: number;
  total_runs: number;
  last_seen_at?: string;
  last_flaky_at?: string;
}

export interface HistoryRegressionRow {
  regressed_in: string;
  regressed_at: string;
  last_status: string;
  last_run_at: string;
  suite: string;
  file: string;
  title: string;
  project: string;
}

export interface HistorySlowRow {
  suite: string;
  file: string;
  title: string;
  project: string;
  avg_duration_ms?: number;
  max_duration_ms?: number;
  last_duration_ms?: number;
  last_run_at?: string;
  last_run_status?: string;
  avg_ms?: number;
  max_ms?: number;
  last_ms?: number;
  runs: number;
}

export interface HistoryFileRow {
  run_id: string;
  started_at: string;
  file: string;
  /** Runner project name the test executions belong to. */
  project: string;
  total: number;
  passed: number;
  flaky: number;
  failed: number;
  timed_out: number;
  interrupted: number;
  skipped: number;
  /** Average non-skipped duration in ms. Omitted by local SQLite; nullable on `zen-server` when all tests are skipped. */
  avg_duration_ms?: number | null;
}

export interface HistoryTestRow {
  run_id?: string;
  started_at: string;
  suite: string;
  file: string;
  title: string;
  project: string;
  total: number;
  passed: number;
  flaky: number;
  failed: number;
  timed_out: number;
  interrupted: number;
  skipped: number;
  avg_duration_ms?: number | null;
}

export interface HistoryData {
  generated_at: string;
  runs: HistoryRun[];
  flaky: HistoryFlakyRow[];
  regressions: HistoryRegressionRow[];
  slowest: HistorySlowRow[];
  project_trends?: { project: string }[];
  files?: HistoryFileRow[];
  tests?: HistoryTestRow[];
}

/** Individual analytics sections that can be selectively queried from the SQLite history store. */
export type HistoryAnalyticsSection =
  'runs' | 'flaky' | 'regressions' | 'slowest' | 'files' | 'tests' | 'project_trends';

/** Optional per-section row caps for SQLite analytics queries; omitted sections use store defaults. */
export interface HistoryAnalyticsLimits {
  /** Maximum number of flaky test rows (default: 100). */
  flaky?: number;
  /** Maximum number of slowest test rows (default: 20). */
  slowest?: number;
}

/** Options for querying aggregated historical data from a `HistoryStore`. */
export interface HistoryQueryOptions {
  /** Maximum number of recent runs to include in the trend window. */
  windowSize?: number;
  /** Optional filter criteria scoping every section (project ID, execution/test environment). */
  filters?: HistoryFilterOptions;
  /** Optional per-section row caps. Honored by `SqliteHistoryStore`; ignored by `RemoteHistoryStore`. */
  limits?: HistoryAnalyticsLimits;
  /** Optional subset of analytics sections to compute. Honored by `SqliteHistoryStore` and forwarded to remote `/api/v1/history?sections=...` (ignored by older servers; `project_trends` maps to `runs` since remote servers include `project_durations` on `runs` rather than a separate `project_trends` array). */
  sections?: readonly HistoryAnalyticsSection[];
}

/** Local SQLite file-based history configuration (zero-config, offline, standalone) */
export interface LocalHistoryConfig {
  mode?: 'local';
  /**
   * Explicit Project / Repo identifier used to group history runs and to scope local history
   * queries. The runs list and every analytics section (flaky, slowest, regressions, spec files,
   * tests, and trends) respect the project filter.
   *
   * Strongly recommended but not required. When omitted, runs are grouped by the resolved project
   * name, so renaming the repository or package would split one project's history across two
   * entries in the dashboard filter; the CLI prints an advisory recommending a project id when
   * local history is enabled without one.
   */
  projectId?: string;
  /**
   * Custom filename for the SQLite database within `<outputDir>`.
   * Defaults to `'history.db'`.
   */
  dbFilename?: string;
  /**
   * Deprecated: use `dbFilename` instead. Custom path or filename for the SQLite database.
   * Defaults to `${outputDir}/history.db`
   */
  dbPath?: string;
  /**
   * Maximum number of historical runs embedded into the static HTML report.
   * Default: 50
   */
  windowSize?: number;
  /**
   * Retention policy: max number of runs to keep in database (or 0 for infinite).
   * Default: 1000
   */
  maxRuns?: number;
}

/** Remote history configuration (team server, LAN dashboard, or cloud Zen Server) */
export interface RemoteHistoryConfig {
  mode: 'remote';
  /**
   * URL of the Zen Reports ingestion server (e.g. 'http://zen.lan:3000' or 'https://api.zen-reporter.io').
   * Required for remote mode (falls back to `ZEN_SERVER_URL` when unset)
   */
  serverUrl?: string;
  /** API key for authenticating with the Zen Server instance; required for remote mode (falls back to `ZEN_SERVER_API_KEY` when unset) */
  apiKey?: string;
  /**
   * Explicit Project / Repo identifier. Required for remote ingestion (falls back to `ZEN_PROJECT_ID` when unset).
   * Must match the project scope of the API key when using a project-scoped key.
   */
  projectId?: string;
  /**
   * Stable CI execution run key for idempotent de-duplication (e.g. process.env.GITHUB_RUN_ID).
   * If omitted, falls back to automatic detection from CI environment variables.
   */
  runId?: string;
  /**
   * Whether to also save a local SQLite copy as a fallback if the remote server is unreachable.
   * Default: true
   */
  fallbackToLocal?: boolean;
  /**
   * Timeout in milliseconds for remote HTTP requests.
   * Reads use `timeoutMs` directly; ingestion POST uses `Math.max(timeoutMs, 30000)`.
   * Binary attachment uploads use `uploadTimeoutMs` instead (default: 5 minutes).
   * Default: 10000
   */
  timeoutMs?: number;
  /**
   * Bounded timeout in milliseconds for binary attachment `PUT` uploads to presigned storage
   * URLs. Defaults to `Math.max(timeoutMs, 300000)` (at least 5 minutes) when omitted, or honors
   * a valid server-supplied `uploadTimeoutMs` hint from the presign response (capped at 1 hour
   * and never below `timeoutMs`). Must be a positive finite number; `0`, negative, and non-finite
   * values are rejected with a clear error.
   */
  uploadTimeoutMs?: number;
  /**
   * Maximum attachment size in bytes allowed for upload. Attachments larger than this are
   * skipped with a warning instead of uploaded, so the rest of the run still ingests cleanly.
   * Must be a positive finite number when provided.
   * Default: 200 MiB (`200 * 1024 * 1024` bytes)
   */
  maxAttachmentSizeBytes?: number;
}

/** Configuration to disable historical tracking entirely */
export interface DisabledHistoryConfig {
  mode: 'off';
}

/**
 * Historical Data Configuration:
 * - `boolean`: true (local default), false (disabled)
 * - `LocalHistoryConfig`: detailed local settings
 * - `RemoteHistoryConfig`: push to central Zen Server (team hosting)
 * - `DisabledHistoryConfig`: turn history off
 */
export type HistoryConfig =
  boolean | LocalHistoryConfig | RemoteHistoryConfig | DisabledHistoryConfig;
