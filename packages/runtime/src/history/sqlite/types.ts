/**
 * Minimal surface of a prepared SQLite statement used by the history store.
 */
export interface SqliteStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  all<T = Record<string, unknown>>(...params: unknown[]): T[];
  get<T = Record<string, unknown>>(...params: unknown[]): T | undefined;
}

/**
 * Minimal surface of a `node:sqlite` `DatabaseSync` connection.
 */
export interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

/**
 * Construction options for the SQLite history store.
 */
export interface SqliteHistoryStoreOptions {
  /** Database file path. Defaults to `<outputDir>/history.db` */
  dbPath: string;
  /** Maximum number of historical runs embedded into the static HTML report. */
  windowSize?: number;
  /** Maximum runs to retain in SQLite (0 = unlimited). */
  maxRuns?: number;
  /** Milliseconds SQLite waits on a locked database before erroring. Defaults to 5000. */
  busyTimeoutMs?: number;
  /** Automatically migrate adjacent runs/*.jsonl on initialization. Defaults to true. */
  autoMigrate?: boolean;
}

/**
 * Summary detail for a run matched by a cleanup selector (e.g. an ambiguous `runName`).
 */
export interface ConflictingRunDetail {
  run_id: string;
  run_name: string;
  started_at: string;
  git_branch: string | null;
  run_files: number;
  run_total: number;
  pass_rate: number | null;
}

/**
 * Selector describing which historical runs a cleanup operation should remove.
 */
export interface CleanHistoryOptions {
  /** If true, removes all historical runs and attached files. */
  all?: boolean;
  /** Delete the most recent N runs. */
  recent?: number;
  /** Keep only the latest N runs, deleting all older runs. */
  keep?: number;
  /** Delete specific runs by IDs. */
  runIds?: string[];
  /** Delete a specific run by ID. */
  runId?: string;
  /** Delete run by run name (if multiple runs share this name, cleanHistory will throw or require runId). */
  runName?: string;
  /** If true, returns the runs and attachments that would be cleaned without modifying anything. */
  dryRun?: boolean;
  /** Optional output directory to resolve attachment file paths. Defaults to database directory. */
  outputDir?: string;
  /** Explicitly control whether to run VACUUM. If omitted, full VACUUM is run only on bulk cleanups (>= 10 runs or all=true). */
  vacuum?: boolean;
}

/**
 * Outcome of a history cleanup operation.
 */
export interface CleanHistoryResult {
  /** Run IDs that were deleted (or would be deleted in dryRun). */
  deletedRunIds: string[];
  /** Number of test case executions deleted. */
  deletedTestCases: number;
  /** Number of attachment files deleted from disk. */
  deletedAttachments: number;
  /** Whether the operation was a dry run. */
  dryRun: boolean;
  /** Whether a full VACUUM was executed. */
  vacuumed: boolean;
}

/**
 * Row shape returned by the `getProjects` ranking query.
 */
export interface ProjectSummaryRow {
  project_id: string;
  project_name: string;
  run_count: number;
  last_run_at: string;
  run_passed: number;
  run_flaky: number;
  run_failed: number;
  run_timed_out: number;
  run_interrupted: number;
}

/**
 * Raw `history_runs` row shape returned by the run listing queries.
 */
export interface RunSummaryRow {
  run_id: string;
  run_name: string;
  started_at: string;
  git_branch: string | null;
  executor_name: string | null;
  executor_email: string | null;
  run_files: number;
  run_total: number;
  run_passed: number;
  run_flaky: number;
  run_failed: number;
  run_skipped: number;
  run_timed_out: number;
  run_interrupted: number;
}
