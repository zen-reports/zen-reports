import { existsSync, readdirSync } from 'fs';
import { resolve } from 'path';
import { normalizeHistoryFilters } from '@zen-reports/zen-core';

/**
 * Locates historic run JSONL files in specified runs directory. Exits process if none are found.
 *
 * @param {string} runsDirPath - Resolved path to runs directory.
 * @param {string} historyDir - Relative history directory name for user diagnostic message.
 * @returns {string[]} Array of JSONL file names.
 */
export function findRunFiles(runsDirPath, historyDir) {
  let files = [];

  try {
    files = readdirSync(runsDirPath).filter((f) => f.endsWith('.jsonl'));
  } catch {
    /* runs dir missing */
  }

  const dbPath = resolve(runsDirPath, '..', 'history.db');
  if (files.length === 0 && !existsSync(dbPath)) {
    throw new Error(`No historic runs found in "${historyDir}". Run your tests first.`);
  }

  return files;
}

/**
 * Prepares the DuckDB source view `history_src` from either `history.db` (SQLite)
 * or fallback newline-delimited JSONL files.
 *
 * @param {object} conn - Active DuckDB connection.
 * @param {string} historyDir - Output directory name.
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @returns {Promise<{ isSqlite: boolean, target: string }>} Source details.
 */
export async function setupHistorySource(conn, historyDir, cwd = process.cwd()) {
  const dbPath = resolve(cwd, historyDir, 'history.db');
  const runsGlob = `${resolve(cwd, historyDir, 'runs')}/*.jsonl`;

  if (existsSync(dbPath)) {
    // Sanitize path against control characters and quote sequences
    const sanitizedDbPath = resolve(dbPath);
    if (/[\0\r\n]/.test(sanitizedDbPath)) {
      throw new Error(`Invalid characters in SQLite database path: "${sanitizedDbPath}"`);
    }
    const escapedPath = sanitizedDbPath.replace(/'/g, "''");
    await conn.run(`ATTACH IF NOT EXISTS '${escapedPath}' AS history (TYPE SQLITE)`);
    const runsColsReader = await conn.runAndReadAll('DESCRIBE history.history_runs');
    const runsColNames = new Set(runsColsReader.getRowObjects().map((c) => String(c.column_name)));
    const execEnvSelect = runsColNames.has('execution_environment')
      ? 'r.execution_environment'
      : 'CAST(NULL AS VARCHAR) AS execution_environment';
    const testEnvSelect = runsColNames.has('test_environment')
      ? 'r.test_environment'
      : 'CAST(NULL AS VARCHAR) AS test_environment';
    await conn.run(`CREATE OR REPLACE VIEW history_src AS
      SELECT
        r.run_id,
        r.run_name,
        r.executor_name,
        r.executor_email,
        r.project_id,
        r.project_name,
        r.started_at,
        r.ended_at,
        r.run_duration_ms,
        r.run_sequential_duration_ms,
        r.run_total,
        r.run_passed,
        r.run_flaky,
        r.run_failed,
        r.run_skipped,
        r.run_timed_out,
        r.run_interrupted,
        r.run_workers,
        r.run_projects,
        r.step_assertions,
        r.step_actions,
        r.step_network,
        r.step_hooks,
        r.step_waits,
        r.step_others,
        r.git_branch,
        r.git_commit,
        r.git_commit_full,
        ${execEnvSelect},
        ${testEnvSelect},
        t.file,
        t.suite,
        t.title,
        t.project,
        t.status,
        t.duration_ms,
        t.attempts,
        t.failed_attempts,
        t.passed_on_retry,
        t.error_message,
        t.error_stack,
        t.error_file,
        t.error_line,
        t.tags
      FROM history.history_runs r
      LEFT JOIN history.history_test_cases t ON r.run_id = t.run_id
    `);
    return { isSqlite: true, target: dbPath };
  } else {
    const escapedGlob = runsGlob.replace(/'/g, "''");
    await conn.run(
      `CREATE OR REPLACE VIEW history_src_raw AS SELECT * FROM read_json('${escapedGlob}', format='newline_delimited', union_by_name=true)`
    );
    const colsReader = await conn.runAndReadAll('DESCRIBE history_src_raw');
    const colNames = new Set(colsReader.getRowObjects().map((c) => String(c.column_name)));
    const extraCols = ['project_id', 'execution_environment', 'test_environment']
      .filter((col) => !colNames.has(col))
      .map((col) => `, CAST(NULL AS VARCHAR) AS ${col}`)
      .join('');
    await conn.run(
      `CREATE OR REPLACE VIEW history_src AS SELECT *${extraCols} FROM history_src_raw`
    );
    return { isSqlite: false, target: runsGlob };
  }
}

/**
 * Initializes and connects to DuckDB in-memory database instance.
 *
 * @returns {Promise<object>} Active DuckDB connection instance.
 */
export async function openDuckDb() {
  try {
    const { DuckDBConnection } = await import('@duckdb/node-api');

    return await DuckDBConnection.create();
  } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND' || e?.code === 'MODULE_NOT_FOUND') {
      throw new Error(
        '@duckdb/node-api is not installed. Install it to use "zr history":\n  npm i -D @duckdb/node-api',
        { cause: e }
      );
    }

    throw e;
  }
}

/**
 * Executes a DuckDB query and formats query results into columns and JS row objects.
 *
 * @param {object} conn - Active DuckDB connection.
 * @param {string} sql - SQL query string to execute.
 * @param {unknown[]} [params] - Query parameters.
 * @returns {Promise<{ columns: string[], rows: Record<string, unknown>[] }>} Formatted query result.
 */
export async function runQuery(conn, sql, params) {
  const reader = await conn.runAndReadAll(sql, params);
  const columns = reader.columnNames();
  const rawRows = reader.getRowsJS();
  const rows = rawRows.map((r) => {
    const obj = {};

    columns.forEach((c, i) => {
      let v = r[i];
      if (typeof v === 'bigint') v = Number(v);
      obj[c] = v ?? null;
    });

    return obj;
  });

  return { columns, rows };
}

/**
 * Builds SQL predicate fragments and bound parameters for shared `HistoryFilterOptions` fields.
 *
 * @param {object} [filters={}] - History scope filter options.
 * @param {string} [filters.projectId] - Exact project identifier filter.
 * @param {string} [filters.executionEnvironment] - Exact execution environment filter.
 * @param {string} [filters.testEnvironment] - Exact test environment filter.
 * @returns {{ clauses: string[], params: unknown[] }} SQL predicate fragments and bound parameters.
 */
export function historyScopeClause(filters = {}) {
  const clauses = [];
  const params = [];

  if (filters.projectId !== undefined) {
    clauses.push('project_id = ?');
    params.push(filters.projectId);
  }

  if (filters.executionEnvironment !== undefined) {
    clauses.push('execution_environment = ?');
    params.push(filters.executionEnvironment);
  }

  if (filters.testEnvironment !== undefined) {
    clauses.push('test_environment = ?');
    params.push(filters.testEnvironment);
  }

  return { clauses, params };
}

/**
 * Scopes a `history_src` DuckDB query to a specific `project_id` and/or environment filters when provided.
 *
 * @param {string} sql - Base SQL query referencing `history_src`.
 * @param {string | object | undefined} projectIdOrFilters - Optional project identifier string or `HistoryFilterOptions`.
 * @returns {{ sql: string, params: unknown[] }} Scoped SQL and bound parameters.
 */
export function scopeHistorySql(sql, projectIdOrFilters) {
  const filters = normalizeHistoryFilters(projectIdOrFilters);
  const { clauses, params } = historyScopeClause(filters);
  if (clauses.length === 0) return { sql, params: [] };
  return {
    sql: sql.replace(
      /\bFROM history_src\b/g,
      `FROM (SELECT * FROM history_src WHERE ${clauses.join(' AND ')}) AS history_src`
    ),
    params,
  };
}

export const SRC = 'history_src';
export const RUNS_SQL = `SELECT DISTINCT
  run_name,
  coalesce(executor_name, executor_email, '') AS executed_by,
  coalesce(git_branch, '') AS branch,
  CASE
    WHEN run_workers IS NOT NULL AND run_workers > 1 THEN 'Parallel (' || run_workers || ')'
    ELSE 'Serial'
  END AS mode,
  started_at,
  run_duration_ms AS duration_ms,
  count(DISTINCT file) AS files,
  run_total AS tests,
  run_passed AS passed,
  coalesce(run_flaky, 0) AS flaky,
  run_failed AS failed,
  run_skipped AS skipped,
  run_timed_out AS timed_out,
  run_interrupted AS interrupted,
  CASE
    WHEN run_total = 0 THEN '0%'
    WHEN run_passed < run_total AND (100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) >= 99.5 THEN cast(floor(100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) as int) || '%'
    WHEN (run_passed + coalesce(run_flaky, 0)) > 0 AND (100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) <= 0.5 THEN cast(ceil(100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) as int) || '%'
    ELSE cast(round(100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) as int) || '%'
  END AS pass_rate
FROM ${SRC}
GROUP BY
  run_name,
  executor_name,
  executor_email,
  git_branch,
  run_workers,
  started_at,
  run_duration_ms,
  run_total,
  run_passed,
  run_flaky,
  run_failed,
  run_skipped,
  run_timed_out,
  run_interrupted
ORDER BY started_at DESC`;
export const FLAKY_SQL = `SELECT suite, file, title, project, count(*) FILTER (status IN ('failed', 'timedOut')) AS failed_runs, count(*) FILTER (status = 'passed') AS passed_runs, sum(passed_on_retry) AS recovered_by_retry, count(*) AS total_runs, max(started_at) FILTER (status IN ('failed', 'timedOut') OR passed_on_retry > 0) AS last_flaky_at, max(started_at) AS last_seen_at FROM ${SRC} GROUP BY suite, file, title, project HAVING (failed_runs > 0 AND passed_runs > 0) OR sum(passed_on_retry) > 0 ORDER BY failed_runs DESC, passed_runs DESC`;
export const REGRESSIONS_SQL = `WITH run_tests AS (SELECT run_id, run_name, suite, file, title, project, max(started_at) AS started_at, CASE WHEN count(*) FILTER (status = 'failed') > 0 THEN 'failed' WHEN count(*) FILTER (status = 'timedOut') > 0 THEN 'timedOut' WHEN count(*) FILTER (status = 'interrupted') > 0 THEN 'interrupted' WHEN count(*) FILTER (status = 'skipped') > 0 THEN 'skipped' ELSE 'passed' END AS status FROM ${SRC} GROUP BY run_id, run_name, suite, file, title, project), ordered AS (SELECT run_id, run_name, started_at, suite, file, title, project, status, row_number() OVER (PARTITION BY suite, file, title, project ORDER BY started_at, run_id) AS seq FROM run_tests), regressions AS (SELECT b.run_name AS regressed_in, b.started_at AS regressed_at, b.suite AS suite, b.file AS file, b.title AS title, b.project AS project FROM ordered b JOIN ordered a ON a.suite = b.suite AND a.file = b.file AND a.title = b.title AND a.project = b.project AND b.seq = a.seq + 1 WHERE a.status = 'passed' AND b.status IN ('failed', 'timedOut', 'interrupted')), latest AS (SELECT run_id, run_name, started_at, status, suite, file, title, project, row_number() OVER (PARTITION BY suite, file, title, project ORDER BY started_at DESC, run_id DESC) AS rn FROM run_tests) SELECT r.suite, r.file, r.title, r.project, r.regressed_in, r.regressed_at, l.status AS last_status, l.started_at AS last_run_at FROM (SELECT r.*, row_number() OVER (PARTITION BY suite, file, title, project ORDER BY regressed_at DESC) AS rn FROM regressions r) r JOIN latest l ON l.suite = r.suite AND l.file = r.file AND l.title = r.title AND l.project = r.project AND l.rn = 1 WHERE r.rn = 1 ORDER BY l.started_at DESC`;
export const SLOW_SQL = `SELECT suite, file, title, project, round(avg(duration_ms), 1) AS avg_duration_ms, max(duration_ms) AS max_duration_ms, arg_max(duration_ms, started_at) AS last_duration_ms, max(started_at) AS last_run_at, arg_max(status, started_at) AS last_run_status, count(*) AS runs FROM ${SRC} GROUP BY suite, file, title, project ORDER BY avg(duration_ms) DESC LIMIT ?`;
export const TREND_SQL = `WITH ordered AS (
  SELECT
    run_id,
    run_name,
    started_at,
    run_total,
    run_passed,
    run_failed,
    round(100.0 * (run_passed + coalesce(run_flaky, 0)) / nullif(run_total, 0), 1) AS pass_rate
  FROM ${SRC}
  GROUP BY run_id, run_name, started_at, run_total, run_passed, run_flaky, run_failed
),
with_diff AS (
  SELECT
    *,
    round(pass_rate - lag(pass_rate) OVER (ORDER BY started_at ASC, run_id ASC), 1) AS diff
  FROM ordered
)
SELECT
  run_name,
  started_at,
  run_total AS total,
  run_passed AS passed,
  run_failed AS failed,
  pass_rate,
  CASE
    WHEN diff > 0 THEN '+' || diff || '%'
    WHEN diff < 0 THEN diff || '%'
    ELSE '-'
  END AS delta
FROM with_diff
ORDER BY started_at ASC, run_id ASC`;
export const DURATION_TREND_SQL = `WITH grouped AS (
  SELECT
    run_id,
    run_name,
    started_at,
    run_duration_ms AS duration_ms
  FROM ${SRC}
  GROUP BY run_id, run_name, started_at, run_duration_ms
  ORDER BY started_at ASC, run_id ASC
)
SELECT
  run_name,
  started_at,
  duration_ms,
  duration_ms - lag(duration_ms) OVER (ORDER BY started_at ASC, run_id ASC) AS raw_delta
FROM grouped
ORDER BY started_at ASC, run_id ASC`;
export const FILES_SQL = `SELECT run_id, started_at, file, count(*) AS total, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) = 0) AS passed, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) > 0) AS flaky, count(*) FILTER (status = 'failed') AS failed, count(*) FILTER (status = 'timedOut') AS timed_out, count(*) FILTER (status = 'interrupted') AS interrupted, count(*) FILTER (status = 'skipped') AS skipped FROM ${SRC} WHERE file IS NOT NULL AND file != '' GROUP BY run_id, started_at, file ORDER BY started_at ASC, file ASC`;
const FILES_SUMMARY_SELECT = `SELECT file, count(DISTINCT run_id) AS runs, count(*) AS total_tests, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) = 0) AS passed, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) > 0) AS flaky, count(*) FILTER (status = 'failed') AS failed, count(*) FILTER (status = 'timedOut') AS timed_out, count(*) FILTER (status = 'interrupted') AS interrupted, count(*) FILTER (status = 'skipped') AS skipped, round(100.0 * count(*) FILTER (status = 'passed') / nullif(count(*), 0), 1) AS pass_rate FROM ${SRC} WHERE file IS NOT NULL AND file != ''`;

/**
 * Appends optional project/file/run-id equality filters to a summary select query.
 *
 * @param {string} baseSql - Base select query ending before GROUP BY.
 * @param {object} [filters={}] - Filter options.
 * @param {string} [filters.projectId] - Exact project identifier filter.
 * @param {string} [filters.executionEnvironment] - Exact execution environment filter.
 * @param {string} [filters.testEnvironment] - Exact test environment filter.
 * @param {string} [filters.projectName] - Exact runner project name filter.
 * @param {string} [filters.file] - Exact spec file path filter.
 * @param {string} [filters.runId] - Exact run id filter.
 * @returns {{ sql: string, params: unknown[] }} Filtered query and bound parameters.
 */
function appendSummaryFilters(baseSql, filters = {}) {
  const { clauses, params } = historyScopeClause(filters);

  if (filters.projectName !== undefined) {
    clauses.push('project = ?');
    params.push(filters.projectName);
  }

  if (filters.file !== undefined) {
    clauses.push('file = ?');
    params.push(filters.file);
  }

  if (filters.runId !== undefined) {
    clauses.push('run_id = ?');
    params.push(filters.runId);
  }

  if (clauses.length === 0) return { sql: baseSql, params };

  return { sql: `${baseSql} AND ${clauses.join(' AND ')}`, params };
}

/**
 * Builds the per-spec-file cross-run summary query with optional filters.
 *
 * @param {object} [filters={}] - Filter options.
 * @param {string} [filters.projectId] - Exact project identifier filter.
 * @param {string} [filters.executionEnvironment] - Exact execution environment filter.
 * @param {string} [filters.testEnvironment] - Exact test environment filter.
 * @param {string} [filters.projectName] - Exact runner project name filter.
 * @param {string} [filters.file] - Exact spec file path filter.
 * @param {string} [filters.runId] - Exact run id filter.
 * @returns {{ sql: string, params: unknown[] }} Query and bound parameters.
 */
export function buildFilesSummarySql(filters = {}) {
  const { sql, params } = appendSummaryFilters(FILES_SUMMARY_SELECT, filters);
  return { sql: `${sql} GROUP BY file ORDER BY total_tests DESC`, params };
}
export const TESTS_SQL = `SELECT run_id, started_at, suite, file, title, project, count(*) AS total, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) = 0) AS passed, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) > 0) AS flaky, count(*) FILTER (status = 'failed') AS failed, count(*) FILTER (status = 'timedOut') AS timed_out, count(*) FILTER (status = 'interrupted') AS interrupted, count(*) FILTER (status = 'skipped') AS skipped, round(avg(duration_ms), 1) AS avg_duration_ms FROM ${SRC} WHERE title IS NOT NULL AND title != '' GROUP BY run_id, started_at, suite, file, title, project ORDER BY started_at ASC, file ASC, title ASC`;
const TESTS_SUMMARY_SELECT = `SELECT suite, file, title, project, count(DISTINCT run_id) AS runs, count(*) AS total_executions, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) = 0) AS passed, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) > 0) AS flaky, count(*) FILTER (status = 'failed') AS failed, count(*) FILTER (status = 'timedOut') AS timed_out, count(*) FILTER (status = 'interrupted') AS interrupted, count(*) FILTER (status = 'skipped') AS skipped, round(avg(duration_ms) FILTER (status != 'skipped'), 1) AS avg_duration_ms, round(100.0 * count(*) FILTER (status = 'passed') / nullif(count(*), 0), 1) AS pass_rate FROM ${SRC} WHERE title IS NOT NULL AND title != ''`;

/**
 * Builds the per-test cross-run summary query with optional filters.
 *
 * @param {object} [filters={}] - Filter options.
 * @param {string} [filters.projectId] - Exact project identifier filter.
 * @param {string} [filters.executionEnvironment] - Exact execution environment filter.
 * @param {string} [filters.testEnvironment] - Exact test environment filter.
 * @param {string} [filters.projectName] - Exact runner project name filter.
 * @param {string} [filters.file] - Exact spec file path filter.
 * @param {string} [filters.runId] - Exact run id filter.
 * @returns {{ sql: string, params: unknown[] }} Query and bound parameters.
 */
export function buildTestsSummarySql(filters = {}) {
  const { sql, params } = appendSummaryFilters(TESTS_SUMMARY_SELECT, filters);
  return {
    sql: `${sql} GROUP BY suite, file, title, project ORDER BY total_executions DESC`,
    params,
  };
}
