import { missingCredentialsClause } from '../common.js';
import { formatDuration } from '@zen-reports/zen-core';
import { extractPositionalArgs, parseDatasetFilters, parsePositiveLimit } from './args.js';

/**
 * Builds the warning printed when `--remote` is requested but remote history
 * credentials cannot be resolved, naming the exact missing values so commands
 * never silently fall back to local history.
 *
 * @param {string[]} missing - Human-readable names of the missing credential values.
 * @returns {string} Warning message explaining how to configure remote history.
 */
export function remoteFallbackWarning(missing) {
  return `⚠ --remote specified, but ${missingCredentialsClause(missing)} — falling back to local history. Set "history.serverUrl" and "history.apiKey" in your Zen config, or the ZEN_SERVER_URL and ZEN_SERVER_API_KEY environment variables, or pass --server-url and --api-key.`;
}

/** Analytics subcommands served from an aggregated `HistoryData` payload (remote `/api/v1/history` or the local SQLite store). */
export const ANALYTICS_SUBS = ['flaky', 'regressions', 'slow', 'trend', 'trends', 'files', 'tests'];

/**
 * Resolves the row limit for the `slow` analytics subcommand from `--limit N` or a
 * positional numeric argument.
 *
 * @param {string[]} subArgs - Raw CLI arguments for the slow subcommand.
 * @returns {number} Positive row limit (default: 10).
 */
export function resolveSlowLimit(subArgs) {
  const limitArgIdx = subArgs.indexOf('--limit');
  if (limitArgIdx >= 0) {
    return parsePositiveLimit(subArgs[limitArgIdx + 1], '--limit');
  }
  const positional = extractPositionalArgs(subArgs.slice(1)).find((arg) => /^\d+$/.test(arg));
  return positional !== undefined ? parsePositiveLimit(positional, '--limit') : 10;
}

/**
 * Builds the runs display table from `HistoryRun` rows, shared by the local SQLite
 * analytics path and the remote `/api/v1/history` payload. Rows are sorted newest
 * first (matching the historic `ORDER BY started_at DESC` runs query).
 *
 * @param {object[]} runs - HistoryRun rows (any order).
 * @returns {{ columns: string[], rows: object[] }} Runs table sorted by start time, newest first.
 */
export function buildRunsTable(runs) {
  const sorted = [...(runs || [])].sort((a, b) => {
    return new Date(b.started_at).getTime() - new Date(a.started_at).getTime();
  });

  const columns = [
    'run_name',
    'executed_by',
    'branch',
    'mode',
    'started_at',
    'duration_ms',
    'files',
    'tests',
    'passed',
    'flaky',
    'failed',
    'skipped',
    'timed_out',
    'interrupted',
    'pass_rate',
  ];
  const rows = sorted.map((r) => ({
    run_name: r.run_name,
    executed_by: r.executor_name || r.executor_email || '',
    branch: r.git_branch || '',
    mode: r.run_workers && r.run_workers > 1 ? `Parallel (${r.run_workers})` : 'Serial',
    started_at: r.started_at,
    duration_ms: r.run_duration_ms,
    files: r.run_files ?? 0,
    tests: r.run_total ?? 0,
    passed: r.run_passed ?? 0,
    flaky: r.run_flaky ?? 0,
    failed: r.run_failed ?? 0,
    skipped: r.run_skipped ?? 0,
    timed_out: r.run_timed_out ?? 0,
    interrupted: r.run_interrupted ?? 0,
    pass_rate: r.pass_rate !== null && r.pass_rate !== undefined ? `${r.pass_rate}%` : '0%',
  }));
  return { columns, rows };
}

/**
 * Builds the pass-rate or duration trend table from run rows.
 *
 * @param {string} metric - Trend metric: "passrate" or "duration".
 * @param {object[]} runs - HistoryRun rows (any order).
 * @returns {{ columns: string[], rows: object[] }} Trend table sorted by start time.
 */
function buildTrendsTable(metric, runs) {
  const sorted = [...runs].sort((a, b) => {
    const delta = new Date(a.started_at).getTime() - new Date(b.started_at).getTime();
    return delta !== 0 ? delta : String(a.run_id ?? '').localeCompare(String(b.run_id ?? ''));
  });

  if (metric === 'duration') {
    const columns = ['run_name', 'started_at', 'duration_ms', 'delta'];
    let previous = null;
    const rows = sorted.map((run) => {
      const durationMs = run.run_duration_ms ?? 0;
      let deltaStr = '-';
      if (previous !== null && durationMs - previous !== 0) {
        const diff = durationMs - previous;
        deltaStr = diff > 0 ? `+${formatDuration(diff)}` : `-${formatDuration(Math.abs(diff))}`;
      }
      previous = durationMs;
      return {
        run_name: run.run_name,
        started_at: run.started_at,
        duration_ms: durationMs,
        delta: deltaStr,
      };
    });
    return { columns, rows };
  }

  const columns = ['run_name', 'started_at', 'total', 'passed', 'failed', 'pass_rate', 'delta'];
  let previousRate = null;
  const rows = sorted.map((run) => {
    const total = run.run_total ?? 0;
    const passed = run.run_passed ?? 0;
    const flaky = run.run_flaky ?? 0;
    const passRate = total > 0 ? Math.round(((100 * (passed + flaky)) / total) * 10) / 10 : 0;
    let deltaStr = '-';
    if (previousRate !== null) {
      const diff = Math.round((passRate - previousRate) * 10) / 10;
      if (diff > 0) deltaStr = `+${diff}%`;
      else if (diff < 0) deltaStr = `${diff}%`;
    }
    previousRate = passRate;
    return {
      run_name: run.run_name,
      started_at: run.started_at,
      total,
      passed,
      failed: run.run_failed ?? 0,
      pass_rate: passRate,
      delta: deltaStr,
    };
  });
  return { columns, rows };
}

/**
 * Checks whether any row in a `files` payload uses the legacy compact remote schema
 * (`test_count` / `fail_count` without per-status breakdown fields).
 *
 * @param {object[]} rows - HistoryFileRow entries from `/api/v1/history` or SQLite.
 * @returns {boolean} True when at least one row uses compact legacy fields.
 */
export function hasCompactFileRows(rows) {
  return (rows || []).some((row) => row.total === undefined && row.test_count !== undefined);
}

/**
 * Emits warnings when remote `files` or `tests` rows omit fields required by active
 * `--run-id` or `--project-name` filters, or when compact legacy file rows are returned.
 *
 * @param {string} sub - Analytics subcommand (`files` or `tests`).
 * @param {object[]} rows - Remote analytics rows for the subcommand.
 * @param {string[]} subArgs - Raw CLI arguments scanned for `--run-id` and `--project-name`.
 * @param {(message: string) => void} [warn=console.warn] - Warning output sink.
 * @returns {void}
 */
export function warnMissingRemoteFilterFields(sub, rows, subArgs, warn = console.warn) {
  if (sub !== 'files' && sub !== 'tests') return;
  const list = Array.isArray(rows) ? rows : [];
  if (sub === 'files' && hasCompactFileRows(list)) {
    warn(
      '⚠ Remote server returned legacy compact file rows — passed/failed are derived from test_count/fail_count, and flaky/timed_out/interrupted/skipped breakdown counts are unavailable. Upgrade Zen Server for full file history.'
    );
  }
  const { runId: runIdFilter, projectName: projectNameFilter } = parseDatasetFilters(subArgs);
  const label = sub === 'files' ? 'file' : 'test';
  if (
    runIdFilter !== undefined &&
    list.length > 0 &&
    list.every((row) => row.run_id === undefined)
  ) {
    warn(
      `⚠ Remote server ${label} history rows do not include "run_id" — --run-id filtering cannot match remote rows. Upgrade Zen Server for per-run ${label} history.`
    );
  }
  if (
    projectNameFilter !== undefined &&
    list.length > 0 &&
    list.every((row) => row.project === undefined)
  ) {
    warn(
      `⚠ Remote server ${label} history rows do not include "project" — --project-name filtering cannot match remote rows. Upgrade Zen Server for per-project ${label} history.`
    );
  }
}

/**
 * Validates that a requested trend metric is supported (`passrate` or `duration`).
 *
 * @param {string} metric - Trend metric argument provided by the user.
 * @returns {void}
 */
export function validateTrendMetric(metric) {
  if (metric !== 'passrate' && metric !== 'duration') {
    throw new Error(`Unknown trend metric "${metric}". Available metrics: "passrate", "duration".`);
  }
}

/**
 * Aggregates per-run file rows into the cross-run per-file summary, applying optional
 * `--file`, `--run-id`, and `--project-name` filters.
 *
 * @param {object[]} rows - HistoryFileRow entries (one per run per file).
 * @param {string[]} subArgs - Raw CLI arguments (scanned for --file, --run-id, --project-name).
 * @returns {{ columns: string[], rows: object[] }} Per-file summary sorted by total tests.
 */
function buildFilesTable(rows, subArgs) {
  const {
    file: fileFilter,
    runId: runIdFilter,
    projectName: projectNameFilter,
  } = parseDatasetFilters(subArgs);
  let filtered = rows;
  if (fileFilter !== undefined) filtered = filtered.filter((row) => row.file === fileFilter);
  if (runIdFilter !== undefined) filtered = filtered.filter((row) => row.run_id === runIdFilter);
  if (projectNameFilter !== undefined) {
    filtered = filtered.filter((row) => row.project === projectNameFilter);
  }

  const byFile = new Map();
  for (const row of filtered) {
    let agg = byFile.get(row.file);
    if (!agg) {
      agg = {
        file: row.file,
        runs: new Set(),
        runCountFallback: 0,
        total: 0,
        passed: 0,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      };
      byFile.set(row.file, agg);
    }
    if (row.run_id) agg.runs.add(row.run_id);
    else if (row.run_count !== undefined) agg.runCountFallback += row.run_count;
    const failedCount = row.failed ?? row.fail_count ?? 0;
    agg.total += row.total ?? row.test_count ?? 0;
    // Legacy compact rows omit status breakdowns, so deriving passed as (test_count - fail_count)
    // is an approximation that folds skipped/flaky/timed_out/interrupted into passed/failed.
    agg.passed +=
      row.passed ?? (row.test_count !== undefined ? Math.max(0, row.test_count - failedCount) : 0);
    agg.flaky += row.flaky ?? 0;
    agg.failed += failedCount;
    agg.timed_out += row.timed_out ?? 0;
    agg.interrupted += row.interrupted ?? 0;
    agg.skipped += row.skipped ?? 0;
  }

  const columns = [
    'file',
    'runs',
    'total_tests',
    'passed',
    'flaky',
    'failed',
    'timed_out',
    'interrupted',
    'skipped',
    'pass_rate',
  ];
  const result = [...byFile.values()].map((agg) => ({
    file: agg.file,
    runs: agg.runs.size > 0 ? agg.runs.size : agg.runCountFallback,
    total_tests: agg.total,
    passed: agg.passed,
    flaky: agg.flaky,
    failed: agg.failed,
    timed_out: agg.timed_out,
    interrupted: agg.interrupted,
    skipped: agg.skipped,
    pass_rate:
      agg.total > 0 ? Math.round(((100 * (agg.passed + agg.flaky)) / agg.total) * 10) / 10 : 0,
  }));
  result.sort((a, b) => b.total_tests - a.total_tests);
  return { columns, rows: result };
}

/**
 * Aggregates per-run test rows into the cross-run per-test summary, applying optional
 * `--file`, `--run-id`, and `--project-name` filters.
 *
 * @param {object[]} rows - HistoryTestRow entries (one per run per test).
 * @param {string[]} subArgs - Raw CLI arguments (scanned for --file, --run-id, --project-name).
 * @returns {{ columns: string[], rows: object[] }} Per-test summary sorted by executions.
 */
function buildTestsTable(rows, subArgs) {
  const {
    file: fileFilter,
    runId: runIdFilter,
    projectName: projectNameFilter,
  } = parseDatasetFilters(subArgs);
  let filtered = rows;
  if (fileFilter !== undefined) filtered = filtered.filter((row) => row.file === fileFilter);
  if (runIdFilter !== undefined) filtered = filtered.filter((row) => row.run_id === runIdFilter);
  if (projectNameFilter !== undefined) {
    filtered = filtered.filter((row) => row.project === projectNameFilter);
  }

  const byTest = new Map();
  for (const row of filtered) {
    const key = `${row.suite ?? ''}\u0000${row.file ?? ''}\u0000${row.title ?? ''}\u0000${row.project ?? ''}`;
    let agg = byTest.get(key);
    if (!agg) {
      agg = {
        suite: row.suite,
        file: row.file,
        title: row.title,
        project: row.project,
        runs: new Set(),
        total: 0,
        passed: 0,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
        durationWeighted: 0,
      };
      byTest.set(key, agg);
    }
    if (row.run_id) agg.runs.add(row.run_id);
    agg.total += row.total ?? 0;
    agg.passed += row.passed ?? 0;
    agg.flaky += row.flaky ?? 0;
    agg.failed += row.failed ?? 0;
    agg.timed_out += row.timed_out ?? 0;
    agg.interrupted += row.interrupted ?? 0;
    agg.skipped += row.skipped ?? 0;
    // Weight by non-skipped executions; avg_duration_ms already excludes skipped tests.
    agg.durationWeighted += (row.avg_duration_ms ?? 0) * ((row.total ?? 0) - (row.skipped ?? 0));
  }

  const columns = [
    'suite',
    'file',
    'title',
    'project',
    'runs',
    'total_executions',
    'passed',
    'flaky',
    'failed',
    'timed_out',
    'interrupted',
    'skipped',
    'avg_duration_ms',
    'pass_rate',
  ];
  const result = [...byTest.values()].map((agg) => ({
    suite: agg.suite,
    file: agg.file,
    title: agg.title,
    project: agg.project,
    runs: agg.runs.size,
    total_executions: agg.total,
    passed: agg.passed,
    flaky: agg.flaky,
    failed: agg.failed,
    timed_out: agg.timed_out,
    interrupted: agg.interrupted,
    skipped: agg.skipped,
    avg_duration_ms:
      agg.total - agg.skipped > 0
        ? Math.round((agg.durationWeighted / (agg.total - agg.skipped)) * 10) / 10
        : 0,
    pass_rate:
      agg.total > 0 ? Math.round(((100 * (agg.passed + agg.flaky)) / agg.total) * 10) / 10 : 0,
  }));
  result.sort((a, b) => b.total_executions - a.total_executions);
  return { columns, rows: result };
}

/**
 * Builds a display table for an analytics subcommand from an aggregated `HistoryData`
 * payload, whether it came from the remote `/api/v1/history` endpoint or the local
 * SQLite history store.
 *
 * @param {string} sub - Analytics subcommand (flaky, regressions, slow, trend, trends, files, tests).
 * @param {object} analytics - Aggregated HistoryData payload.
 * @param {string[]} subArgs - Raw CLI arguments (used for slow limit and files/tests filters).
 * @param {number} [slowLimit] - Row limit for the slow subcommand.
 * @param {string} [trendMetric] - Pre-validated trend metric ("passrate" or "duration").
 * @returns {{ columns: string[], rows: object[] } | null} Display table, or null for unmapped subcommands.
 */
export function buildAnalyticsTable(sub, analytics, subArgs, slowLimit, trendMetric) {
  if (sub === 'flaky') {
    const columns = [
      'suite',
      'file',
      'title',
      'project',
      'failed_runs',
      'passed_runs',
      'recovered_by_retry',
      'total_runs',
      'last_flaky_at',
      'last_seen_at',
    ];
    const rows = (analytics.flaky || []).map((row) => ({
      suite: row.suite,
      file: row.file,
      title: row.title,
      project: row.project,
      failed_runs: row.failed_runs,
      passed_runs: row.passed_runs,
      recovered_by_retry: row.recovered_by_retry,
      total_runs: row.total_runs,
      last_flaky_at: row.last_flaky_at,
      last_seen_at: row.last_seen_at,
    }));
    return { columns, rows };
  }
  if (sub === 'regressions') {
    const columns = [
      'suite',
      'file',
      'title',
      'project',
      'regressed_in',
      'regressed_at',
      'last_status',
      'last_run_at',
    ];
    const rows = (analytics.regressions || []).map((row) => ({
      suite: row.suite,
      file: row.file,
      title: row.title,
      project: row.project,
      regressed_in: row.regressed_in,
      regressed_at: row.regressed_at,
      last_status: row.last_status,
      last_run_at: row.last_run_at,
    }));
    return { columns, rows };
  }
  if (sub === 'slow') {
    const columns = [
      'suite',
      'file',
      'title',
      'project',
      'avg_duration_ms',
      'max_duration_ms',
      'last_duration_ms',
      'last_run_at',
      'last_run_status',
      'runs',
    ];
    const rows = (analytics.slowest || []).slice(0, slowLimit).map((row) => ({
      suite: row.suite,
      file: row.file,
      title: row.title,
      project: row.project,
      avg_duration_ms: row.avg_duration_ms ?? row.avg_ms,
      max_duration_ms: row.max_duration_ms ?? row.max_ms,
      last_duration_ms: row.last_duration_ms ?? row.last_ms,
      last_run_at: row.last_run_at,
      last_run_status: row.last_run_status,
      runs: row.runs,
    }));
    return { columns, rows };
  }
  if (sub === 'trend' || sub === 'trends') {
    const metric = trendMetric ?? (extractPositionalArgs(subArgs.slice(1))[0] || 'passrate');
    return buildTrendsTable(metric, analytics.runs || []);
  }
  if (sub === 'files') {
    return buildFilesTable(analytics.files || [], subArgs);
  }
  if (sub === 'tests') {
    return buildTestsTable(analytics.tests || [], subArgs);
  }
  return null;
}

/**
 * Returns the empty-state message and export entity name for an analytics subcommand.
 *
 * @param {string} sub - Analytics subcommand.
 * @param {string} [trendMetric] - Resolved trend metric ("passrate" or "duration").
 * @returns {{ emptyMessage: string, entityName: string }} Display strings for handleDataset.
 */
export function analyticsDisplayMeta(sub, trendMetric) {
  switch (sub) {
    case 'flaky':
      return { emptyMessage: 'No flaky tests found.', entityName: 'flaky tests' };
    case 'regressions':
      return { emptyMessage: 'No test regressions found.', entityName: 'regressions' };
    case 'slow':
      return { emptyMessage: 'No slow tests found.', entityName: 'slow tests' };
    case 'trend':
    case 'trends':
      return trendMetric === 'duration'
        ? { emptyMessage: 'No duration trend data found.', entityName: 'duration trend' }
        : { emptyMessage: 'No trend data found.', entityName: 'pass rate trend' };
    case 'files':
      return { emptyMessage: 'No spec files history found.', entityName: 'spec files' };
    case 'tests':
      return { emptyMessage: 'No test history found.', entityName: 'tests' };
    default:
      return { emptyMessage: 'No data found.', entityName: sub };
  }
}
