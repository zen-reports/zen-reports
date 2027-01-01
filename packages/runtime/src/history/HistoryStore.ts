import type {
  CoverageHistoryData,
  CoverageHistoryQueryOptions,
  CoverageReportPayload,
  CoverageRunFileReport,
  CoverageRunReport,
  HistoryData,
  HistoryQueryOptions,
  RemoteProjectSummary,
} from '@zen-reports/zen-core';
import type { WriteRunHistoryOptions } from '../runHistoryWriter.js';

/**
 * Storage adapter interface for recording and querying historical test execution data.
 * Decouples the Playwright reporter and CLI commands from the underlying storage engine
 * (e.g. SQLite, PostgreSQL, or remote HTTP ingestion API).
 *
 * Remote implementations (`RemoteHistoryStore`) follow a two-class error contract:
 * - `RemoteHistoryError` for HTTP error responses (preserving the HTTP `status` code, e.g. 400/403 project-scope rejections).
 * - `RemoteNetworkError` for non-HTTP transport or parsing failures, discriminated by `kind`
 *   (`'timeout' | 'unreachable' | 'invalid-json' | 'invalid-response'`).
 */
export interface HistoryStore {
  /**
   * Initializes tables, schema migrations, or network connections.
   */
  init(): Promise<void>;

  /**
   * Persists a completed test run and all of its individual test case executions.
   *
   * Remote implementations may throw `RemoteHistoryError` on HTTP failures or
   * `RemoteNetworkError` on timeout/network failures.
   *
   * @param options - Run metadata, summary metrics, test cases, and step category counts.
   * @returns The unique run ID assigned to this execution.
   */
  saveRun(options: WriteRunHistoryOptions): Promise<string>;

  /**
   * Queries aggregated historical metrics for HTML report embedding or CLI display.
   *
   * Note on `projectId` scoping: `RemoteHistoryStore` falls back to its configured `projectId`
   * (from options or `ZEN_PROJECT_ID`) when `options.filters` omits `projectId`, because remote
   * servers are multi-project. `SqliteHistoryStore` remains unscoped by default unless an explicit
   * `projectId` is passed, because local `history.db` is typically single-project.
   *
   * Remote implementations may throw `RemoteHistoryError` on HTTP failures (e.g. 400/403
   * project-scope errors or fallback errors) or `RemoteNetworkError` on timeout, unreachable host,
   * malformed JSON, or invalid response shape.
   *
   * @param options - Query options controlling window size, filters, per-section limits, and sections.
   * @returns Formatted historical dataset containing runs, flaky tests, regressions, and slowest tests.
   */
  getHistoryData(options?: HistoryQueryOptions): Promise<HistoryData>;

  /**
   * Lists projects that have recorded runs, newest activity first.
   *
   * Implemented by both storage engines so project discovery behaves identically
   * for local SQLite history and remote Zen server history.
   *
   * Remote implementations may throw `RemoteHistoryError` on HTTP failures or
   * `RemoteNetworkError` on timeout, unreachable host, malformed JSON, or invalid response shape.
   *
   * @returns Per-project summaries with run counts and the latest run outcome.
   */
  getProjects(): Promise<RemoteProjectSummary[]>;

  /**
   * Reconstructs full ReportData for a specific historical test run from the database.
   *
   * Remote implementations may throw `RemoteHistoryError` on 400/403 project-scope errors or
   * `RemoteNetworkError` on timeout, unreachable host, or malformed JSON.
   *
   * @param runId - Unique identifier of the test run.
   * @returns Reconstructed ReportData object or null if not found.
   */
  getRunReport(runId: string): Promise<import('@zen-reports/zen-core').ReportData | null>;

  /**
   * Persists or idempotently replaces coverage metrics and per-file details for a recorded run.
   *
   * @param runId - Unique identifier of the run in history storage.
   * @param coverage - Canonical coverage report payload to persist.
   * @returns Resolves once coverage persistence completes.
   */
  saveCoverage(runId: string, coverage: CoverageReportPayload): Promise<void>;

  /**
   * Retrieves coverage summary and file metrics for a specific run.
   *
   * @param runId - Unique identifier of the run.
   * @param options - Optional query flags (e.g. `includeLines` to include per-file `lineHits`).
   * @returns Run coverage report or `null` if the run or coverage data does not exist.
   */
  getRunCoverage(
    runId: string,
    options?: { includeLines?: boolean }
  ): Promise<CoverageRunReport | null>;

  /**
   * Retrieves detailed coverage metrics and line hits for a single file within a run.
   *
   * @param runId - Unique identifier of the run.
   * @param filePath - POSIX relative file path within the coverage report.
   * @returns Per-file coverage detail or `null` if the run or file is not found.
   */
  getRunCoverageFile(runId: string, filePath: string): Promise<CoverageRunFileReport | null>;

  /**
   * Queries historical per-run coverage summaries ordered oldest-first for trend visualization.
   *
   * @param options - Optional window size and filter criteria (project, environment, git branch).
   * @returns Historical coverage trend points.
   */
  getCoverageHistory(options?: CoverageHistoryQueryOptions): Promise<CoverageHistoryData>;

  /**
   * Closes database connections, flushes buffered writes, or releases file locks.
   */
  close(): Promise<void>;
}
