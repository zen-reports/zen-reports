import type { HistoryFilterOptions } from './history.js';

/**
 * Aggregated coverage metric totals and percentages for a file or entire test run.
 */
export interface CoverageMetrics {
  linesTotal: number;
  linesCovered: number;
  /** Rounded to 2 decimals; null when `linesTotal === 0`. */
  linesPct: number | null;
  statementsTotal: number;
  statementsCovered: number;
  /** Rounded to 2 decimals; null when `statementsTotal === 0`. */
  statementsPct: number | null;
  // Phase 2 (optional/nullable in Phase 1 so schema stays forward-compatible)
  functionsTotal?: number | null;
  functionsCovered?: number | null;
  functionsPct?: number | null;
  branchesTotal?: number | null;
  branchesCovered?: number | null;
  branchesPct?: number | null;
}

/**
 * Minimum percentage thresholds (0-100) for coverage gating.
 */
export interface CoverageThresholdConfig {
  lines?: number;
  statements?: number;
  functions?: number;
  branches?: number;
}

/**
 * Per-file function execution detail (populated in Phase 2).
 */
export interface CoverageFunctionDetail {
  name: string;
  line: number;
  hits: number;
}

/**
 * Per-file branch execution detail (populated in Phase 2).
 */
export interface CoverageBranchDetail {
  line: number;
  column: number;
  hits: number[];
}

/**
 * Per-file coverage summary and optional line/function/branch hit details.
 */
export interface CoverageFilePayload {
  /** POSIX relative path (max 1024 chars, no ".." traversal). */
  filePath: string;
  summary: CoverageMetrics;
  /** 1-based line number string -> hit count. */
  lineHits?: Record<string, number>;
  // Phase 2 optional details
  functions?: CoverageFunctionDetail[];
  branches?: CoverageBranchDetail[];
}

/**
 * Canonical coverage report payload ingested via `POST /api/v1/runs/:runId/coverage`
 * and written to `coverage-final.json`.
 */
export interface CoverageReportPayload {
  schemaVersion: 1;
  /** Source test runner or mode (e.g. 'playwright' | 'vitest' | 'node' | 'merged'). */
  runner?: string;
  /** ISO-8601 generation timestamp. */
  generatedAt: string;
  summary: CoverageMetrics;
  thresholds?: CoverageThresholdConfig | null;
  thresholdPassed?: boolean | null;
  files: CoverageFilePayload[];
}

/**
 * Per-run coverage response returned by `GET /api/v1/runs/:runId/coverage`
 * and `HistoryStore.getRunCoverage`.
 */
export interface CoverageRunReport {
  runId: string;
  runner?: string | null;
  generatedAt: string;
  summary: CoverageMetrics;
  thresholds?: CoverageThresholdConfig | null;
  thresholdPassed?: boolean | null;
  files: CoverageFilePayload[];
}

/**
 * Per-file coverage detail returned by `GET /api/v1/runs/:runId/coverage/file`
 * and `HistoryStore.getRunCoverageFile`.
 */
export interface CoverageRunFileReport {
  runId: string;
  filePath: string;
  summary: CoverageMetrics;
  lineHits: Record<string, number>;
  functions?: CoverageFunctionDetail[];
  branches?: CoverageBranchDetail[];
}

/**
 * Single historical run coverage data point returned in `CoverageHistoryData.runs`.
 */
export interface CoverageHistoryPoint {
  run_id: string;
  run_name: string;
  project_id?: string | null;
  started_at: string;
  git_branch?: string | null;
  git_commit?: string | null;
  runner?: string | null;
  summary: CoverageMetrics;
}

/**
 * Historical coverage trend series returned by `GET /api/v1/history/coverage`
 * and `HistoryStore.getCoverageHistory`.
 */
export interface CoverageHistoryData {
  runs: CoverageHistoryPoint[];
}

/**
 * Supported coverage output formatters.
 */
export type CoverageFormat = 'cli' | 'markdown' | 'html' | 'json';

/**
 * User-facing coverage configuration block accepted by reporters and CLI configs.
 */
export interface CoverageConfig {
  /** Whether coverage collection/reporting/upload is enabled. */
  enabled?: boolean;
  /** Output formats to emit (e.g. `['cli', 'json', 'html', 'markdown']`). */
  formats?: CoverageFormat[];
  /** Directory where coverage reports are written. */
  outputDir?: string;
  /** Glob patterns of files to include in coverage. */
  include?: string[];
  /** Glob patterns of files to exclude from coverage. */
  exclude?: string[];
  /** Minimum coverage percentage thresholds. */
  thresholds?: CoverageThresholdConfig;
  /** Optional explicit path to a `coverage-final.json` file to ingest post-run. */
  reportPath?: string;
}

/**
 * Filter criteria for querying historical coverage trends.
 */
export interface CoverageHistoryFilterOptions extends HistoryFilterOptions {
  gitBranch?: string;
}

/**
 * Query options for `HistoryStore.getCoverageHistory`.
 */
export interface CoverageHistoryQueryOptions {
  /** Maximum number of recent runs to include (1..200, default 50). */
  windowSize?: number;
  /** Optional filter criteria scoping the coverage history series. */
  filters?: CoverageHistoryFilterOptions;
}

/** Maximum allowed length for a canonical POSIX relative `filePath`. */
export const MAX_COVERAGE_FILE_PATH_LENGTH = 1024;

/**
 * Computes a rounded percentage (to 2 decimal places) or returns `null` when `total === 0`.
 *
 * @param covered - Number of covered units.
 * @param total - Total number of coverable units.
 * @returns Percentage rounded to 2 decimals, or `null` when `total <= 0`.
 */
export function computeCoveragePct(covered: number, total: number): number | null {
  if (!Number.isFinite(total) || total <= 0) {
    return null;
  }
  const clampedCovered = Math.max(0, Math.min(covered, total));
  return Math.round((clampedCovered / total) * 10000) / 100;
}

/**
 * Normalizes and validates a coverage file path against the Shared Contract rules
 * (POSIX separators, relative path, no `..` traversal segments, max 1024 chars).
 *
 * @param rawPath - Raw file path to normalize and validate.
 * @returns Normalized POSIX relative path, or `null` when invalid or unsafe.
 */
export function normalizeCoverageFilePath(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  let normalized = rawPath.replace(/\\/g, '/').trim();
  while (normalized.startsWith('./')) {
    normalized = normalized.slice(2);
  }
  if (!normalized || normalized.length > MAX_COVERAGE_FILE_PATH_LENGTH) {
    return null;
  }
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
    return null;
  }
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.' || seg === '')) {
    return null;
  }
  return normalized;
}

/**
 * Evaluates configured coverage thresholds against a `CoverageMetrics` summary.
 *
 * Returns `null` when no thresholds are configured, `true` when all configured
 * thresholds are met (or the corresponding total is `0`), and `false` if any
 * configured threshold fails.
 *
 * @param summary - Overall `CoverageMetrics` summary.
 * @param thresholds - Optional threshold configuration.
 * @returns `true`, `false`, or `null` if no thresholds apply.
 */
export function evaluateCoverageThresholds(
  summary: CoverageMetrics,
  thresholds?: CoverageThresholdConfig | null
): boolean | null {
  if (!thresholds) return null;

  const checks: Array<[number | undefined, number | null | undefined]> = [
    [thresholds.lines, summary.linesPct],
    [thresholds.statements, summary.statementsPct],
    [thresholds.functions, summary.functionsPct],
    [thresholds.branches, summary.branchesPct],
  ];

  let hasThreshold = false;
  for (const [minPct, actualPct] of checks) {
    if (minPct === undefined) continue;
    hasThreshold = true;
    if (actualPct !== null && actualPct !== undefined && actualPct < minPct) {
      return false;
    }
  }

  return hasThreshold ? true : null;
}
