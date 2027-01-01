import {
  normalizeCoverageFilePath,
  type CoverageBranchDetail,
  type CoverageFilePayload,
  type CoverageFunctionDetail,
  type CoverageHistoryData,
  type CoverageHistoryFilterOptions,
  type CoverageHistoryPoint,
  type CoverageMetrics,
  type CoverageReportPayload,
  type CoverageRunFileReport,
  type CoverageRunReport,
  type CoverageThresholdConfig,
} from '@zen-reports/zen-core';
import type { SqliteDatabase } from './types.js';

interface CoverageMetricsRow {
  lines_total: number;
  lines_covered: number;
  lines_pct: number | null;
  statements_total: number;
  statements_covered: number;
  statements_pct: number | null;
  functions_total: number | null;
  functions_covered: number | null;
  functions_pct: number | null;
  branches_total: number | null;
  branches_covered: number | null;
  branches_pct: number | null;
}

interface CoverageRunRow extends CoverageMetricsRow {
  run_id: string;
  runner: string | null;
  generated_at: string;
  thresholds_json: string | null;
  threshold_passed: number | null;
}

interface CoverageFileRow extends CoverageMetricsRow {
  file_path: string;
  line_hits_json?: string | null;
  details_json: string | null;
}

interface CoverageHistoryRow extends CoverageMetricsRow {
  run_id: string;
  run_name: string;
  project_id: string | null;
  started_at: string;
  git_branch: string | null;
  git_commit: string | null;
  runner: string | null;
}

/**
 * Converts a SQLite row containing coverage metric columns into a `CoverageMetrics` object.
 *
 * @param row - SQLite row with `lines_*`, `statements_*`, `functions_*`, and `branches_*` columns.
 * @returns Normalized `CoverageMetrics` object.
 */
function rowToCoverageMetrics(row: CoverageMetricsRow): CoverageMetrics {
  const metrics: CoverageMetrics = {
    linesTotal: Number(row.lines_total),
    linesCovered: Number(row.lines_covered),
    linesPct: row.lines_pct !== null && row.lines_pct !== undefined ? Number(row.lines_pct) : null,
    statementsTotal: Number(row.statements_total),
    statementsCovered: Number(row.statements_covered),
    statementsPct:
      row.statements_pct !== null && row.statements_pct !== undefined
        ? Number(row.statements_pct)
        : null,
  };

  if (row.functions_total !== null && row.functions_total !== undefined) {
    metrics.functionsTotal = Number(row.functions_total);
    metrics.functionsCovered =
      row.functions_covered !== null && row.functions_covered !== undefined
        ? Number(row.functions_covered)
        : null;
    metrics.functionsPct =
      row.functions_pct !== null && row.functions_pct !== undefined
        ? Number(row.functions_pct)
        : null;
  }

  if (row.branches_total !== null && row.branches_total !== undefined) {
    metrics.branchesTotal = Number(row.branches_total);
    metrics.branchesCovered =
      row.branches_covered !== null && row.branches_covered !== undefined
        ? Number(row.branches_covered)
        : null;
    metrics.branchesPct =
      row.branches_pct !== null && row.branches_pct !== undefined ? Number(row.branches_pct) : null;
  }

  return metrics;
}

/**
 * Safely parses serialized `thresholds_json` into a `CoverageThresholdConfig` or `null`.
 *
 * @param raw - JSON string or null from SQLite.
 * @returns Parsed `CoverageThresholdConfig`, or `null` when absent or malformed.
 */
function parseThresholdsJson(raw: string | null): CoverageThresholdConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as CoverageThresholdConfig)
      : null;
  } catch {
    return null;
  }
}

/**
 * Safely parses `line_hits_json` into a `Record<string, number>`.
 *
 * @param raw - JSON string or null from SQLite.
 * @returns Parsed line hit map.
 */
function parseLineHitsJson(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Safely parses Phase 2 `details_json` (`functions` / `branches`).
 *
 * @param raw - JSON string or null from SQLite.
 * @returns Parsed optional `functions` and `branches` arrays.
 */
function parseDetailsJson(raw: string | null): {
  functions?: CoverageFunctionDetail[];
  branches?: CoverageBranchDetail[];
} {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as {
      functions?: CoverageFunctionDetail[];
      branches?: CoverageBranchDetail[];
    };
    return {
      ...(Array.isArray(parsed?.functions) ? { functions: parsed.functions } : {}),
      ...(Array.isArray(parsed?.branches) ? { branches: parsed.branches } : {}),
    };
  } catch {
    return {};
  }
}

/**
 * Persists or idempotently replaces coverage summary and per-file rows for `runId`
 * inside a single `BEGIN IMMEDIATE` transaction.
 *
 * @param db - Open SQLite database connection.
 * @param runId - Existing run ID in `history_runs`.
 * @param coverage - Canonical coverage report payload to store.
 * @returns {void}
 */
export function saveCoverageInDb(
  db: SqliteDatabase,
  runId: string,
  coverage: CoverageReportPayload
): void {
  const existingRun = db.prepare('SELECT 1 FROM history_runs WHERE run_id = ?').get(runId);
  if (!existingRun) {
    throw new Error(`Cannot save coverage: run "${runId}" does not exist in history_runs.`);
  }

  const seenPaths = new Set<string>();
  const normalizedFiles = coverage.files.map((file) => {
    const normalized = normalizeCoverageFilePath(file.filePath);
    if (!normalized) {
      throw new Error(`Invalid coverage filePath "${file.filePath}".`);
    }
    if (seenPaths.has(normalized)) {
      throw new Error(`Duplicate coverage filePath "${normalized}" in payload.`);
    }
    seenPaths.add(normalized);
    return { ...file, filePath: normalized };
  });

  const s = coverage.summary;
  const thresholdsJson =
    coverage.thresholds && Object.keys(coverage.thresholds).length > 0
      ? JSON.stringify(coverage.thresholds)
      : null;
  const thresholdPassedInt =
    coverage.thresholdPassed === true ? 1 : coverage.thresholdPassed === false ? 0 : null;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM history_coverage_files WHERE run_id = ?').run(runId);

    db.prepare(
      `INSERT OR REPLACE INTO history_coverage_runs (
        run_id, runner, generated_at,
        lines_total, lines_covered, lines_pct,
        statements_total, statements_covered, statements_pct,
        functions_total, functions_covered, functions_pct,
        branches_total, branches_covered, branches_pct,
        thresholds_json, threshold_passed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      runId,
      coverage.runner ?? null,
      coverage.generatedAt,
      s.linesTotal,
      s.linesCovered,
      s.linesPct ?? null,
      s.statementsTotal,
      s.statementsCovered,
      s.statementsPct ?? null,
      s.functionsTotal ?? null,
      s.functionsCovered ?? null,
      s.functionsPct ?? null,
      s.branchesTotal ?? null,
      s.branchesCovered ?? null,
      s.branchesPct ?? null,
      thresholdsJson,
      thresholdPassedInt
    );

    const insertFileStmt = db.prepare(
      `INSERT INTO history_coverage_files (
        run_id, file_path,
        lines_total, lines_covered, lines_pct,
        statements_total, statements_covered, statements_pct,
        functions_total, functions_covered, functions_pct,
        branches_total, branches_covered, branches_pct,
        line_hits_json, details_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const file of normalizedFiles) {
      const fsSummary = file.summary;
      const lineHitsJson = file.lineHits ? JSON.stringify(file.lineHits) : null;
      const hasDetails = Boolean(file.functions?.length || file.branches?.length);
      const detailsJson = hasDetails
        ? JSON.stringify({
            ...(file.functions ? { functions: file.functions } : {}),
            ...(file.branches ? { branches: file.branches } : {}),
          })
        : null;

      insertFileStmt.run(
        runId,
        file.filePath,
        fsSummary.linesTotal,
        fsSummary.linesCovered,
        fsSummary.linesPct ?? null,
        fsSummary.statementsTotal,
        fsSummary.statementsCovered,
        fsSummary.statementsPct ?? null,
        fsSummary.functionsTotal ?? null,
        fsSummary.functionsCovered ?? null,
        fsSummary.functionsPct ?? null,
        fsSummary.branchesTotal ?? null,
        fsSummary.branchesCovered ?? null,
        fsSummary.branchesPct ?? null,
        lineHitsJson,
        detailsJson
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Queries run-level and per-file coverage metrics from SQLite for `runId`.
 *
 * @param db - Open SQLite database connection.
 * @param runId - Run identifier to query.
 * @param includeLines - When true, includes `lineHits` for every file; defaults to `false`.
 * @returns `CoverageRunReport` or `null` when coverage is not recorded for `runId`.
 */
export function queryRunCoverage(
  db: SqliteDatabase,
  runId: string,
  includeLines = false
): CoverageRunReport | null {
  const runRow = db
    .prepare(
      `SELECT
        run_id, runner, generated_at,
        lines_total, lines_covered, lines_pct,
        statements_total, statements_covered, statements_pct,
        functions_total, functions_covered, functions_pct,
        branches_total, branches_covered, branches_pct,
        thresholds_json, threshold_passed
      FROM history_coverage_runs
      WHERE run_id = ?`
    )
    .get<CoverageRunRow>(runId);

  if (!runRow) {
    return null;
  }

  const lineHitsCol = includeLines ? ', line_hits_json' : '';
  const fileRows = db
    .prepare(
      `SELECT
        file_path,
        lines_total, lines_covered, lines_pct,
        statements_total, statements_covered, statements_pct,
        functions_total, functions_covered, functions_pct,
        branches_total, branches_covered, branches_pct,
        details_json${lineHitsCol}
      FROM history_coverage_files
      WHERE run_id = ?
      ORDER BY file_path ASC`
    )
    .all<CoverageFileRow>(runId);

  const files: CoverageFilePayload[] = fileRows.map((row) => {
    const details = parseDetailsJson(row.details_json);
    return {
      filePath: row.file_path,
      summary: rowToCoverageMetrics(row),
      ...(includeLines ? { lineHits: parseLineHitsJson(row.line_hits_json) } : {}),
      ...(details.functions ? { functions: details.functions } : {}),
      ...(details.branches ? { branches: details.branches } : {}),
    };
  });

  return {
    runId: runRow.run_id,
    runner: runRow.runner ?? null,
    generatedAt: runRow.generated_at,
    summary: rowToCoverageMetrics(runRow),
    thresholds: parseThresholdsJson(runRow.thresholds_json),
    thresholdPassed:
      runRow.threshold_passed === null || runRow.threshold_passed === undefined
        ? null
        : Boolean(runRow.threshold_passed),
    files,
  };
}

/**
 * Queries per-file coverage metrics and line hits from SQLite for `(runId, filePath)`.
 *
 * @param db - Open SQLite database connection.
 * @param runId - Run identifier to query.
 * @param filePath - Relative POSIX file path.
 * @returns `CoverageRunFileReport` or `null` when missing.
 */
export function queryRunCoverageFile(
  db: SqliteDatabase,
  runId: string,
  filePath: string
): CoverageRunFileReport | null {
  if (!filePath || !filePath.trim()) {
    throw new Error('filePath is required');
  }
  const normalized = normalizeCoverageFilePath(filePath);
  if (!normalized) {
    return null;
  }

  const row = db
    .prepare(
      `SELECT
        file_path,
        lines_total, lines_covered, lines_pct,
        statements_total, statements_covered, statements_pct,
        functions_total, functions_covered, functions_pct,
        branches_total, branches_covered, branches_pct,
        line_hits_json, details_json
      FROM history_coverage_files
      WHERE run_id = ? AND file_path = ?`
    )
    .get<CoverageFileRow>(runId, normalized);

  if (!row) {
    return null;
  }

  const details = parseDetailsJson(row.details_json);
  return {
    runId,
    filePath: row.file_path,
    summary: rowToCoverageMetrics(row),
    lineHits: parseLineHitsJson(row.line_hits_json),
    ...(details.functions ? { functions: details.functions } : {}),
    ...(details.branches ? { branches: details.branches } : {}),
  };
}

/**
 * Queries historical coverage trend points ordered oldest-first, matching
 * `GET /api/v1/history/coverage`.
 *
 * @param db - Open SQLite database connection.
 * @param windowSize - Maximum number of recent runs to return (clamped to `1..200`).
 * @param filters - Optional project, environment, and git branch filters.
 * @returns `CoverageHistoryData` with oldest-first `runs`.
 */
export function queryCoverageHistory(
  db: SqliteDatabase,
  windowSize = 50,
  filters: CoverageHistoryFilterOptions = {}
): CoverageHistoryData {
  const clampedLimit = Math.min(200, Math.max(1, Math.trunc(windowSize)));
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
  if (filters.gitBranch) {
    whereClauses.push('r.git_branch = ?');
    whereParams.push(filters.gitBranch);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT * FROM (
        SELECT
          r.run_id,
          r.run_name,
          r.project_id,
          r.started_at,
          r.git_branch,
          r.git_commit,
          coalesce(c.runner, r.runner) AS runner,
          c.lines_total, c.lines_covered, c.lines_pct,
          c.statements_total, c.statements_covered, c.statements_pct,
          c.functions_total, c.functions_covered, c.functions_pct,
          c.branches_total, c.branches_covered, c.branches_pct
        FROM history_coverage_runs c
        JOIN history_runs r ON r.run_id = c.run_id
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      ORDER BY started_at ASC`
    )
    .all<CoverageHistoryRow>(...whereParams, clampedLimit);

  const runs: CoverageHistoryPoint[] = rows.map((row) => ({
    run_id: row.run_id,
    run_name: row.run_name,
    project_id: row.project_id ?? null,
    started_at: row.started_at,
    git_branch: row.git_branch ?? null,
    git_commit: row.git_commit ?? null,
    runner: row.runner ?? null,
    summary: rowToCoverageMetrics(row),
  }));

  return { runs };
}
