import { computePassRate } from '@zen-reports/zen-core';
import type { RemoteProjectSummary } from '@zen-reports/zen-core';
import { deriveRunStatus } from './coerce.js';
import type {
  ConflictingRunDetail,
  ProjectSummaryRow,
  RunSummaryRow,
  SqliteDatabase,
} from './types.js';

/**
 * Computes the pass rate for a run outcome row.
 *
 * Counts flaky tests as passed (mirroring `cleanup.ts` and the analytics
 * queries) so every surface reports the same percentage for a run.
 *
 * @param row - Raw run outcome counts from `history_runs`.
 * @returns Pass rate percentage, or 0 when the run recorded no tests.
 */
function passRateOf(row: RunSummaryRow): number {
  return row.run_total > 0
    ? computePassRate({
        total: row.run_total,
        passed: row.run_passed,
        flaky: row.run_flaky,
        failed: row.run_failed,
        skipped: row.run_skipped,
        timedOut: row.run_timed_out,
        interrupted: row.run_interrupted,
      })
    : 0;
}

/**
 * Retrieves all historical runs ordered by started_at DESC.
 *
 * File counts come from a single grouped join over `history_test_cases`
 * instead of a correlated subquery per run row. The optional limit is bound
 * as a parameter rather than interpolated into the SQL text.
 *
 * @param db - Open SQLite database connection.
 * @param limit - Optional maximum number of runs to return.
 * @returns List of run summary records.
 */
export function queryRuns(db: SqliteDatabase, limit?: number): ConflictingRunDetail[] {
  const hasLimit = typeof limit === 'number' && Number.isSafeInteger(limit) && limit > 0;
  const sql = `
    SELECT
      r.run_id,
      r.run_name,
      r.started_at,
      r.git_branch,
      r.executor_name,
      r.executor_email,
      coalesce(file_counts.run_files, 0) AS run_files,
      r.run_total,
      r.run_passed,
      coalesce(r.run_flaky, 0) AS run_flaky,
      r.run_failed,
      r.run_skipped,
      r.run_timed_out,
      r.run_interrupted
    FROM history_runs r
    LEFT JOIN (
      SELECT run_id, count(DISTINCT file) AS run_files
      FROM history_test_cases
      GROUP BY run_id
    ) file_counts ON file_counts.run_id = r.run_id
    ORDER BY r.started_at DESC
    ${hasLimit ? 'LIMIT ?' : ''}
  `;

  const stmt = db.prepare(sql);
  const rawRuns = hasLimit ? stmt.all<RunSummaryRow>(limit) : stmt.all<RunSummaryRow>();

  return rawRuns.map((r) => ({
    run_id: r.run_id,
    run_name: r.run_name,
    started_at: r.started_at,
    git_branch: r.git_branch,
    executor_name: r.executor_name,
    executor_email: r.executor_email,
    run_files: r.run_files,
    run_total: r.run_total,
    pass_rate: passRateOf(r),
  }));
}

/**
 * Lists projects that have recorded runs, newest activity first.
 *
 * Mirrors the remote `GET /api/v1/projects` contract so callers can discover projects
 * identically whether history is stored locally or remotely.
 *
 * @param db - Open SQLite database connection.
 * @returns Per-project summaries with run counts and the latest run outcome.
 */
export function queryProjects(db: SqliteDatabase): RemoteProjectSummary[] {
  const rows = db
    .prepare(
      `
      WITH ranked AS (
        SELECT
          COALESCE(r.project_id, '') AS project_id,
          COALESCE(r.project_name, '') AS project_name,
          r.started_at AS last_run_at,
          r.run_passed,
          COALESCE(r.run_flaky, 0) AS run_flaky,
          r.run_failed,
          r.run_timed_out,
          r.run_interrupted,
          ROW_NUMBER() OVER (
            PARTITION BY COALESCE(r.project_id, '') ORDER BY r.started_at DESC
          ) AS rn,
          COUNT(*) OVER (PARTITION BY COALESCE(r.project_id, '')) AS run_count
        FROM history_runs r
      )
      SELECT
        project_id, project_name, run_count, last_run_at,
        run_passed, run_flaky, run_failed, run_timed_out, run_interrupted
      FROM ranked
      WHERE rn = 1
      ORDER BY last_run_at DESC
    `
    )
    .all<ProjectSummaryRow>();

  return rows.map((row) => ({
    projectId: row.project_id,
    projectName: row.project_name,
    runCount: Number(row.run_count) || 0,
    lastRunAt: row.last_run_at,
    lastRunStatus: deriveRunStatus(row),
  }));
}
