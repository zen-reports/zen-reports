import { normalizeHistoryFilters } from '@zen-reports/zen-core';
import type {
  HistoryAnalyticsLimits,
  HistoryAnalyticsSection,
  HistoryData,
  HistoryFileRow,
  HistoryFilterOptions,
  HistoryFlakyRow,
  HistoryRegressionRow,
  HistoryRun,
  HistorySlowRow,
  HistoryTestRow,
} from '@zen-reports/zen-core';
import type { SqliteDatabase } from './types.js';

/** Default row cap for the flaky analytics section (dashboard payload hygiene). */
const DEFAULT_FLAKY_LIMIT = 100;

/** Default row cap for the slowest analytics section (dashboard payload hygiene). */
const DEFAULT_SLOWEST_LIMIT = 20;

/**
 * Raw `history_runs` row shape returned by the analytics runs query.
 */
interface AnalyticsRunRow extends Record<string, unknown> {
  run_files: number;
  step_assertions: number;
  step_actions: number;
  step_network: number;
  step_hooks: number;
  step_waits: number;
  step_others: number;
}

/**
 * Builds the shared WHERE clause and bound parameters for analytics queries.
 *
 * The runs query and every analytics CTE share this clause, so filtered insights never mix
 * runs from other projects or environments.
 *
 * @param filters - Normalized history filter options.
 * @returns SQL WHERE fragment (empty string when unscoped) and its positional parameters.
 */
function buildScope(filters: {
  projectId?: string;
  executionEnvironment?: string;
  testEnvironment?: string;
}): { whereSql: string; whereParams: Array<string | number> } {
  const whereClauses: string[] = [];
  const whereParams: Array<string | number> = [];

  if (filters.projectId) {
    whereClauses.push('r.project_id = ?');
    whereParams.push(filters.projectId);
  }
  if (filters.executionEnvironment) {
    whereClauses.push('r.execution_environment = ?');
    whereParams.push(filters.executionEnvironment);
  }
  if (filters.testEnvironment) {
    whereClauses.push('r.test_environment = ?');
    whereParams.push(filters.testEnvironment);
  }

  return {
    whereSql: whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '',
    whereParams,
  };
}

/**
 * Maps a raw analytics run row onto the public `HistoryRun` model.
 *
 * @param r - Raw run row from the analytics query.
 * @returns Normalized history run record.
 */
function toHistoryRun(r: AnalyticsRunRow): HistoryRun {
  const hasStepCategories =
    (r.step_assertions || 0) +
      (r.step_actions || 0) +
      (r.step_network || 0) +
      (r.step_hooks || 0) +
      (r.step_waits || 0) +
      (r.step_others || 0) >
    0;

  return {
    run_id: String(r.run_id),
    run_name: String(r.run_name),
    started_at: String(r.started_at),
    run_duration_ms: Number(r.run_duration_ms),
    run_sequential_duration_ms:
      r.run_sequential_duration_ms !== null ? Number(r.run_sequential_duration_ms) : null,
    run_workers: r.run_workers !== null ? Number(r.run_workers) : undefined,
    run_files: Number(r.run_files || 0),
    run_total: Number(r.run_total),
    run_passed: Number(r.run_passed),
    run_flaky: Number(r.run_flaky || 0),
    run_failed: Number(r.run_failed),
    run_skipped: Number(r.run_skipped),
    run_timed_out: Number(r.run_timed_out),
    run_interrupted: Number(r.run_interrupted),
    pass_rate: r.pass_rate !== null ? Number(r.pass_rate) : null,
    git_branch: r.git_branch ? String(r.git_branch) : undefined,
    executor_name: r.executor_name ? String(r.executor_name) : undefined,
    executor_email: r.executor_email ? String(r.executor_email) : undefined,
    git_commit: r.git_commit ? String(r.git_commit) : undefined,
    git_commit_full: r.git_commit_full ? String(r.git_commit_full) : undefined,
    runner_version: r.runner_version ? String(r.runner_version) : undefined,
    runner: r.runner ? String(r.runner) : undefined,
    os_name: r.os_name ? String(r.os_name) : undefined,
    execution_environment: r.execution_environment ? String(r.execution_environment) : undefined,
    test_environment: r.test_environment ? String(r.test_environment) : undefined,
    step_categories: hasStepCategories
      ? {
          assertions: Number(r.step_assertions || 0),
          actions: Number(r.step_actions || 0),
          network: Number(r.step_network || 0),
          hooks: Number(r.step_hooks || 0),
          waits: Number(r.step_waits || 0),
          others: Number(r.step_others || 0),
        }
      : undefined,
  };
}

/**
 * Generates aggregated historical data from the SQLite database.
 *
 * Unlike `RemoteHistoryStore`, this store does not fall back to a configured default `projectId`
 * when `projectIdOrFilters` omits it; local queries remain unscoped unless an explicit
 * `projectId` is provided.
 *
 * File counts and the slowest-test "last run" values are computed with grouped joins and
 * window functions instead of correlated subqueries, so each analytics section scans the
 * recent-run window once instead of re-looking-up per run row or per test group.
 *
 * @param db - Open SQLite database connection.
 * @param windowSize - Maximum number of recent runs in the shared window; the runs list and every
 * analytics section (flaky, slowest, regressions, files, tests, project trends) are limited to it.
 * @param projectIdOrFilters - Optional project ID string or filter options scoping every section.
 * @param limits - Optional per-section row caps; omitted sections fall back to the dashboard defaults.
 * @param sections - Optional subset of analytics sections to compute; omitted sections return empty arrays.
 * @returns Aggregated history dataset.
 */
export function queryHistoryData(
  db: SqliteDatabase,
  windowSize: number,
  projectIdOrFilters?: string | HistoryFilterOptions,
  limits?: HistoryAnalyticsLimits,
  sections?: readonly HistoryAnalyticsSection[]
): HistoryData {
  const filters = normalizeHistoryFilters(projectIdOrFilters);
  const { whereSql, whereParams } = buildScope(filters);
  const flakyLimit = limits?.flaky ?? DEFAULT_FLAKY_LIMIT;
  const slowestLimit = limits?.slowest ?? DEFAULT_SLOWEST_LIMIT;
  const selected = sections ? new Set(sections) : null;
  const want = (section: HistoryAnalyticsSection): boolean => !selected || selected.has(section);

  let runs: HistoryRun[] = [];
  if (want('runs')) {
    const runsStmt = db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      ),
      file_counts AS (
        SELECT t.run_id, count(DISTINCT t.file) AS run_files
        FROM history_test_cases t
        JOIN recent_runs rr ON rr.run_id = t.run_id
        GROUP BY t.run_id
      )
      SELECT * FROM (
        SELECT
          r.run_id, r.run_name, r.started_at, r.run_duration_ms,
          r.run_sequential_duration_ms, r.run_workers,
          coalesce(fc.run_files, 0) AS run_files,
          r.run_total, r.run_passed, coalesce(r.run_flaky, 0) AS run_flaky, r.run_failed, r.run_skipped, r.run_timed_out, r.run_interrupted,
          round(100.0 * (r.run_passed + coalesce(r.run_flaky, 0)) / nullif(r.run_total, 0), 1) AS pass_rate,
          r.step_assertions, r.step_actions, r.step_network, r.step_hooks, r.step_waits, r.step_others,
          r.git_branch,
          r.executor_name,
          r.executor_email, r.git_commit, r.git_commit_full,
          r.runner_version, r.runner, r.os_name,
          r.execution_environment, r.test_environment
        FROM history_runs r
        JOIN recent_runs rr ON rr.run_id = r.run_id
        LEFT JOIN file_counts fc ON fc.run_id = r.run_id
      )
      ORDER BY started_at ASC
    `);

    const rawRuns = runsStmt.all(...whereParams, windowSize) as unknown as AnalyticsRunRow[];
    runs = rawRuns.map(toHistoryRun);
  }

  let flaky: HistoryFlakyRow[] = [];
  if (want('flaky')) {
    const flakyStmt = db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        COALESCE(t.suite, '') AS suite,
        t.file,
        t.title,
        COALESCE(t.project, '') AS project,
        count(CASE WHEN t.status IN ('failed', 'timedOut') THEN 1 END) AS failed_runs,
        count(CASE WHEN t.status = 'passed' THEN 1 END) AS passed_runs,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) > 0 THEN 1 END) AS recovered_by_retry,
        count(*) AS total_runs,
        max(CASE WHEN t.status IN ('failed', 'timedOut') OR (t.status = 'passed' AND coalesce(t.passed_on_retry, 0) > 0) THEN r.started_at END) AS last_flaky_at,
        max(r.started_at) AS last_seen_at
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      GROUP BY COALESCE(t.suite, ''), t.file, t.title, COALESCE(t.project, '')
      HAVING (failed_runs > 0 AND passed_runs > 0) OR recovered_by_retry > 0
      ORDER BY failed_runs DESC, recovered_by_retry DESC, total_runs DESC, t.title ASC, t.file ASC, COALESCE(t.suite, '') ASC, COALESCE(t.project, '') ASC
      LIMIT ?
    `);
    flaky = flakyStmt.all<HistoryFlakyRow>(...whereParams, windowSize, flakyLimit) || [];
  }

  let slowest: HistorySlowRow[] = [];
  if (want('slowest')) {
    const slowestStmt = db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      ),
      last_duration AS (
        SELECT suite, file, title, project, last_duration_ms
        FROM (
          SELECT
            t.suite, t.file, t.title, t.project,
            t.duration_ms AS last_duration_ms,
            row_number() OVER (
              PARTITION BY t.suite, t.file, t.title, t.project
              ORDER BY r.started_at DESC, r.run_id DESC
            ) AS rn
          FROM history_test_cases t
          JOIN recent_runs r ON t.run_id = r.run_id
          WHERE t.duration_ms IS NOT NULL AND t.status != 'skipped'
        )
        WHERE rn = 1
      ),
      last_status AS (
        SELECT suite, file, title, project, last_run_status
        FROM (
          SELECT
            t.suite, t.file, t.title, t.project,
            t.status AS last_run_status,
            row_number() OVER (
              PARTITION BY t.suite, t.file, t.title, t.project
              ORDER BY r.started_at DESC, r.run_id DESC
            ) AS rn
          FROM history_test_cases t
          JOIN recent_runs r ON t.run_id = r.run_id
        )
        WHERE rn = 1
      )
      SELECT
        t.suite, t.file, t.title, t.project,
        round(avg(CASE WHEN t.status != 'skipped' THEN t.duration_ms END), 1) AS avg_duration_ms,
        max(CASE WHEN t.status != 'skipped' THEN t.duration_ms END) AS max_duration_ms,
        ld.last_duration_ms,
        max(r.started_at) AS last_run_at,
        ls.last_run_status,
        count(CASE WHEN t.status != 'skipped' THEN 1 END) AS runs
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      LEFT JOIN last_duration ld
        ON ld.suite IS t.suite AND ld.file IS t.file AND ld.title IS t.title AND ld.project IS t.project
      LEFT JOIN last_status ls
        ON ls.suite IS t.suite AND ls.file IS t.file AND ls.title IS t.title AND ls.project IS t.project
      GROUP BY t.suite, t.file, t.title, t.project
      HAVING avg_duration_ms IS NOT NULL
      ORDER BY avg_duration_ms DESC
      LIMIT ?
    `);
    slowest = slowestStmt.all<HistorySlowRow>(...whereParams, windowSize, slowestLimit) || [];
  }

  let regressions: HistoryRegressionRow[] = [];
  if (want('regressions')) {
    const regressionsStmt = db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.run_name, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      ),
      run_tests AS (
        SELECT
          r.run_id,
          r.run_name,
          t.suite,
          t.file,
          t.title,
          t.project,
          r.started_at,
          CASE
            WHEN count(CASE WHEN t.status = 'failed' THEN 1 END) > 0 THEN 'failed'
            WHEN count(CASE WHEN t.status = 'timedOut' THEN 1 END) > 0 THEN 'timedOut'
            WHEN count(CASE WHEN t.status = 'interrupted' THEN 1 END) > 0 THEN 'interrupted'
            WHEN count(CASE WHEN t.status = 'skipped' THEN 1 END) > 0 THEN 'skipped'
            ELSE 'passed'
          END AS status
        FROM history_test_cases t
        JOIN recent_runs r ON t.run_id = r.run_id
        GROUP BY r.run_id, r.run_name, t.suite, t.file, t.title, t.project, r.started_at
      ),
      ordered AS (
        SELECT
          run_id, run_name, started_at, suite, file, title, project, status,
          row_number() OVER (PARTITION BY suite, file, title, project ORDER BY started_at, run_id) AS seq
        FROM run_tests
      ),
      regressions AS (
        SELECT
          b.run_name AS regressed_in,
          b.started_at AS regressed_at,
          b.suite, b.file, b.title, b.project
        FROM ordered b
        JOIN ordered a ON a.suite IS b.suite AND a.file IS b.file AND a.title IS b.title AND a.project IS b.project AND b.seq = a.seq + 1
        WHERE a.status = 'passed' AND b.status IN ('failed', 'timedOut', 'interrupted')
      ),
      latest AS (
        SELECT
          run_id, run_name, started_at, status, suite, file, title, project,
          row_number() OVER (PARTITION BY suite, file, title, project ORDER BY started_at DESC, run_id DESC) AS rn
        FROM run_tests
      )
      SELECT
        r.suite, r.file, r.title, r.project, r.regressed_in, r.regressed_at,
        l.status AS last_status, l.started_at AS last_run_at
      FROM (
        SELECT r.*, row_number() OVER (PARTITION BY suite, file, title, project ORDER BY regressed_at DESC) AS rn
        FROM regressions r
      ) r
      JOIN latest l ON l.suite IS r.suite AND l.file IS r.file AND l.title IS r.title AND l.project IS r.project AND l.rn = 1
      WHERE r.rn = 1
      ORDER BY l.started_at DESC
    `);
    regressions = regressionsStmt.all<HistoryRegressionRow>(...whereParams, windowSize) || [];
  }

  let files: HistoryFileRow[] = [];
  if (want('files')) {
    const filesStmt = db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        t.run_id,
        r.started_at,
        t.file,
        COALESCE(t.project, '') AS project,
        count(*) AS total,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) = 0 THEN 1 END) AS passed,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) > 0 THEN 1 END) AS flaky,
        count(CASE WHEN t.status = 'failed' THEN 1 END) AS failed,
        count(CASE WHEN t.status = 'timedOut' THEN 1 END) AS timed_out,
        count(CASE WHEN t.status = 'interrupted' THEN 1 END) AS interrupted,
        count(CASE WHEN t.status = 'skipped' THEN 1 END) AS skipped
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      WHERE t.file IS NOT NULL AND t.file != ''
      GROUP BY t.run_id, r.started_at, t.file, COALESCE(t.project, '')
      ORDER BY r.started_at ASC, t.file ASC
    `);
    files = filesStmt.all<HistoryFileRow>(...whereParams, windowSize) || [];
  }

  let tests: HistoryTestRow[] = [];
  if (want('tests')) {
    const testsStmt = db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        t.run_id,
        r.started_at,
        COALESCE(t.suite, '') AS suite,
        t.file,
        t.title,
        COALESCE(t.project, '') AS project,
        count(*) AS total,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) = 0 THEN 1 END) AS passed,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) > 0 THEN 1 END) AS flaky,
        count(CASE WHEN t.status = 'failed' THEN 1 END) AS failed,
        count(CASE WHEN t.status = 'timedOut' THEN 1 END) AS timed_out,
        count(CASE WHEN t.status = 'interrupted' THEN 1 END) AS interrupted,
        count(CASE WHEN t.status = 'skipped' THEN 1 END) AS skipped,
        round(avg(CASE WHEN t.status != 'skipped' THEN t.duration_ms END), 1) AS avg_duration_ms
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      WHERE t.title IS NOT NULL AND t.title != ''
      GROUP BY t.run_id, r.started_at, COALESCE(t.suite, ''), t.file, t.title, COALESCE(t.project, '')
      ORDER BY r.started_at ASC, t.file ASC, t.title ASC
    `);
    tests = testsStmt.all<HistoryTestRow>(...whereParams, windowSize) || [];
  }

  let projectTrends: { project: string }[] = [];
  if (want('project_trends')) {
    const projectTrendsStmt = db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        t.run_id,
        r.started_at,
        t.project,
        round(sum(t.duration_ms) / 1000.0, 2) AS duration_sec
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      WHERE t.project IS NOT NULL AND t.project != ''
      GROUP BY t.run_id, r.started_at, t.project
      ORDER BY r.started_at ASC
    `);
    const projectDurationsRows = projectTrendsStmt.all(...whereParams, windowSize) as {
      run_id: string;
      project: string;
      duration_sec: number;
    }[];

    if (runs.length > 0) {
      const projectDurationsByRun: Record<string, Record<string, number>> = {};
      for (const row of projectDurationsRows) {
        if (!projectDurationsByRun[row.run_id]) {
          projectDurationsByRun[row.run_id] = {};
        }
        projectDurationsByRun[row.run_id][row.project] = row.duration_sec;
      }

      for (const run of runs) {
        if (projectDurationsByRun[run.run_id]) {
          run.project_durations = projectDurationsByRun[run.run_id];
        }
      }
    }

    // One entry per distinct project appearing in the window, not per (run, project) pair.
    projectTrends = [...new Set(projectDurationsRows.map((r) => r.project))].map((project) => ({
      project,
    }));
  }

  return {
    generated_at: new Date().toISOString(),
    runs,
    flaky,
    regressions,
    slowest,
    files,
    tests,
    project_trends: projectTrends,
  };
}
