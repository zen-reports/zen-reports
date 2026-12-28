import type {
  HistoryAnalyticsLimits,
  HistoryAnalyticsSection,
  HistoryData,
  HistoryFilterOptions,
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
   * (from options or `ZEN_PROJECT_ID`) when `projectIdOrFilters` omits `projectId`, because remote
   * servers are multi-project. `SqliteHistoryStore` remains unscoped by default unless an explicit
   * `projectId` is passed, because local `history.db` is typically single-project.
   *
   * Remote implementations may throw `RemoteHistoryError` on HTTP failures (e.g. 400/403
   * project-scope errors or fallback errors) or `RemoteNetworkError` on timeout, unreachable host,
   * malformed JSON, or invalid response shape.
   *
   * @param windowSize - Maximum number of recent runs to include in the trend window.
   * @param projectIdOrFilters - Optional project ID string or filter options scoping the query.
   * @param limits - Optional per-section row caps. Honored by `SqliteHistoryStore`; ignored by `RemoteHistoryStore` (remote servers may apply their own caps).
   * @param sections - Optional subset of analytics sections to compute. Honored by `SqliteHistoryStore`; ignored by `RemoteHistoryStore` (which returns the full server payload).
   * @returns Formatted historical dataset containing runs, flaky tests, regressions, and slowest tests.
   */
  getHistoryData(
    windowSize?: number,
    projectIdOrFilters?: string | HistoryFilterOptions,
    limits?: HistoryAnalyticsLimits,
    sections?: readonly HistoryAnalyticsSection[]
  ): Promise<HistoryData>;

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
   * Closes database connections, flushes buffered writes, or releases file locks.
   */
  close(): Promise<void>;
}
