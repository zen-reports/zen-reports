import * as p from '@clack/prompts';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import {
  buildFilesSummarySql,
  buildTestsSummarySql,
  checkDatabaseSizeWarning,
  exportTableToCsv,
  findRunFiles,
  FLAKY_SQL,
  formatDate,
  getFlagValue,
  openDuckDb,
  getReportOutputDir,
  loadZenConfig,
  pingRemoteHealth,
  printPaginatedTable,
  printTable,
  REGRESSIONS_SQL,
  resolveRemoteBrowseOnce,
  capitalizeFirst,
  missingCredentialsClause,
  runQuery,
  RUNS_SQL,
  scopeHistorySql,
  setupHistorySource,
  SLOW_SQL,
  SRC,
  TREND_SQL,
  DURATION_TREND_SQL,
} from './common.js';
import { formatDuration, generateExportFilename } from '@zen-reports/zen-core';
import { printHelp } from './help.js';

/**
 * Writes `history.json` and strips any legacy embedded `<script id="history-data">`
 * tag from `index.html` (if `index.html` exists).
 *
 * @param {object} historyData - Complete aggregated HistoryData payload.
 * @param {string} historyDir - Output report directory path.
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @returns {void}
 */
export function syncHistoryArtifacts(historyData, historyDir, cwd = process.cwd()) {
  const historyPath = resolve(cwd, historyDir, 'history.json');
  writeFileSync(historyPath, JSON.stringify(historyData, null, 2), 'utf8');

  const indexPath = resolve(cwd, historyDir, 'index.html');
  if (existsSync(indexPath)) {
    try {
      let html = readFileSync(indexPath, 'utf8');
      if (html.includes('<script id="history-data"')) {
        html = html.replace(
          /<script id="history-data" type="application\/json">[\s\S]*?<\/script>/,
          ''
        );
        writeFileSync(indexPath, html, 'utf8');
      }
    } catch {
      /* ignore index.html update errors */
    }
  }
}

/**
 * Parses user-provided selection string containing indices and hyphenated ranges (e.g. "1", "1-3", "2, 5-7, 10").
 *
 * @param {string} input - User input string.
 * @param {number} max - Maximum allowed 1-based index.
 * @returns {number[]} Sorted unique list of 1-based indices, or empty array if invalid.
 */
export function parseRangeSelection(input, max) {
  if (!input || !input.trim()) return [];

  const trimmed = input.trim();
  if (trimmed.toLowerCase() === 'all') {
    return Array.from({ length: max }, (_, i) => i + 1);
  }

  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const selected = new Set();

  for (const part of parts) {
    if (part.includes('-')) {
      const rangeParts = part.split('-').map((p) => p.trim());
      if (rangeParts.length !== 2) return [];
      const start = parseInt(rangeParts[0], 10);
      const end = parseInt(rangeParts[1], 10);
      if (isNaN(start) || isNaN(end) || start < 1 || end < 1 || start > max || end > max) {
        return [];
      }
      const min = Math.min(start, end);
      const high = Math.max(start, end);
      for (let i = min; i <= high; i++) {
        selected.add(i);
      }
    } else {
      const num = parseInt(part, 10);
      if (isNaN(num) || num < 1 || num > max) {
        return [];
      }
      selected.add(num);
    }
  }

  return Array.from(selected).sort((a, b) => a - b);
}

/**
 * Extracts positional arguments from a CLI argument list by excluding flags and option parameter values.
 *
 * @param {string[]} args - Raw CLI arguments.
 * @returns {string[]} Filtered positional arguments.
 */
export function extractPositionalArgs(args) {
  return args.filter((arg, idx, arr) => {
    if (arg.startsWith('-')) return false;
    const prev = arr[idx - 1];
    if (prev && (prev === '--limit' || prev === '--export' || prev === '-e')) return false;
    return true;
  });
}

/**
 * Parses the mode-agnostic history query scope options accepted by history commands
 * (`--project`, `--window-size`, `--execution-env`, `--test-env`).
 *
 * @param {string[]} args - Raw CLI arguments to scan for flag values.
 * @returns {{ projectId: string | undefined, windowSize: number | undefined, executionEnvironment: string | undefined, testEnvironment: string | undefined }} Parsed query overrides.
 */
export function parseHistoryQueryOptions(args) {
  const projectId = getFlagValue(args, '--project');
  const rawWindowSize = getFlagValue(args, '--window-size');
  const executionEnvironment = getFlagValue(args, '--execution-env');
  const testEnvironment = getFlagValue(args, '--test-env');

  if (rawWindowSize === undefined) {
    return {
      projectId: projectId || undefined,
      windowSize: undefined,
      executionEnvironment: executionEnvironment || undefined,
      testEnvironment: testEnvironment || undefined,
    };
  }

  const windowSize = Number.parseInt(rawWindowSize, 10);
  if (!Number.isFinite(windowSize) || windowSize <= 0) {
    throw new Error(
      `Invalid value for --window-size: "${rawWindowSize}". Expected a positive integer.`
    );
  }

  return {
    projectId: projectId || undefined,
    windowSize,
    executionEnvironment: executionEnvironment || undefined,
    testEnvironment: testEnvironment || undefined,
  };
}

/**
 * Parses dataset-specific filter flags (`--project-name`, `--file`, `--run-id`) used by the
 * `files` and `tests` history subcommands. Scope flags (`--project`, `--execution-env`,
 * `--test-env`) are parsed separately by `parseHistoryQueryOptions`.
 *
 * @param {string[]} args - Raw CLI arguments.
 * @returns {{ projectName: string | undefined, file: string | undefined, runId: string | undefined }} Dataset filter values.
 */
function parseDatasetFilters(args) {
  return {
    projectName: getFlagValue(args, '--project-name'),
    file: getFlagValue(args, '--file'),
    runId: getFlagValue(args, '--run-id'),
  };
}

/**
 * Builds the warning printed when `--remote` is requested but remote history
 * credentials cannot be resolved, naming the exact missing values so commands
 * never silently fall back to local history.
 *
 * @param {string[]} missing - Human-readable names of the missing credential values.
 * @returns {string} Warning message explaining how to configure remote history.
 */
function remoteFallbackWarning(missing) {
  return `⚠ --remote specified, but ${missingCredentialsClause(missing)} — falling back to local history. Set "history.serverUrl" and "history.apiKey" in your Zen config, or the ZEN_SERVER_URL and ZEN_SERVER_API_KEY environment variables, or pass --server-url and --api-key.`;
}

/** Analytics subcommands that can be served from the remote `/api/v1/history` payload. */
const REMOTE_ANALYTICS_SUBS = ['flaky', 'regressions', 'slow', 'trend', 'trends', 'files', 'tests'];

/**
 * Resolves the row limit for the `slow` analytics subcommand from `--limit N` or a
 * positional numeric argument, mirroring the local DuckDB slow query.
 *
 * @param {string[]} subArgs - Raw CLI arguments for the slow subcommand.
 * @returns {number} Positive row limit (default: 10).
 */
function resolveSlowLimit(subArgs) {
  const limitArgIdx = subArgs.indexOf('--limit');
  const positional = extractPositionalArgs(subArgs.slice(1)).find((arg) => /^\d+$/.test(arg));
  const rawLimit = limitArgIdx >= 0 ? subArgs[limitArgIdx + 1] : positional;
  return Math.max(1, parseInt(rawLimit, 10) || 10);
}

/**
 * Builds the pass-rate or duration trend table from remote runs, mirroring the column
 * shapes of the local TREND_SQL / DURATION_TREND_SQL queries.
 *
 * @param {string} metric - Trend metric: "passrate" or "duration".
 * @param {object[]} runs - Remote HistoryRun rows (any order).
 * @returns {{ columns: string[], rows: object[] }} Trend table sorted by start time.
 */
function buildRemoteTrendsTable(metric, runs) {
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
 * Aggregates remote per-run file rows into the cross-run per-file summary that the local
 * `files` subcommand produces, applying optional `--file`/`--run-id` filters.
 *
 * @param {object[]} rows - Remote HistoryFileRow entries (one per run per file).
 * @param {string[]} subArgs - Raw CLI arguments (scanned for --file and --run-id).
 * @returns {{ columns: string[], rows: object[] }} Per-file summary sorted by total tests.
 */
function buildRemoteFilesTable(rows, subArgs) {
  const { file: fileFilter, runId: runIdFilter } = parseDatasetFilters(subArgs);
  let filtered = rows;
  if (fileFilter !== undefined) filtered = filtered.filter((row) => row.file === fileFilter);
  if (runIdFilter !== undefined) filtered = filtered.filter((row) => row.run_id === runIdFilter);

  const byFile = new Map();
  for (const row of filtered) {
    let agg = byFile.get(row.file);
    if (!agg) {
      agg = {
        file: row.file,
        runs: new Set(),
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
    agg.total += row.total ?? 0;
    agg.passed += row.passed ?? 0;
    agg.flaky += row.flaky ?? 0;
    agg.failed += row.failed ?? 0;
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
    runs: agg.runs.size,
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
 * Aggregates remote per-run test rows into the cross-run per-test summary that the local
 * `tests` subcommand produces, applying optional `--file`/`--run-id` filters.
 *
 * @param {object[]} rows - Remote HistoryTestRow entries (one per run per test).
 * @param {string[]} subArgs - Raw CLI arguments (scanned for --file and --run-id).
 * @returns {{ columns: string[], rows: object[] }} Per-test summary sorted by executions.
 */
function buildRemoteTestsTable(rows, subArgs) {
  const { file: fileFilter, runId: runIdFilter } = parseDatasetFilters(subArgs);
  let filtered = rows;
  if (fileFilter !== undefined) filtered = filtered.filter((row) => row.file === fileFilter);
  if (runIdFilter !== undefined) filtered = filtered.filter((row) => row.run_id === runIdFilter);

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
    agg.durationWeighted += (row.avg_duration_ms ?? 0) * (row.total ?? 0);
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
    avg_duration_ms: agg.total > 0 ? Math.round((agg.durationWeighted / agg.total) * 10) / 10 : 0,
    pass_rate:
      agg.total > 0 ? Math.round(((100 * (agg.passed + agg.flaky)) / agg.total) * 10) / 10 : 0,
  }));
  result.sort((a, b) => b.total_executions - a.total_executions);
  return { columns, rows: result };
}

/**
 * Builds a display table for a remote analytics subcommand from the aggregated
 * `/api/v1/history` payload, mirroring the column shapes the local DuckDB analytics
 * queries produce.
 *
 * @param {string} sub - Analytics subcommand (flaky, regressions, slow, trend, trends, files, tests).
 * @param {object} analytics - Aggregated HistoryData from the remote server.
 * @param {string[]} subArgs - Raw CLI arguments (used for slow limit and files/tests filters).
 * @param {number} [slowLimit] - Row limit for the slow subcommand.
 * @returns {{ columns: string[], rows: object[] } | null} Display table, or null for unmapped subcommands.
 */
export function buildRemoteAnalyticsTable(sub, analytics, subArgs, slowLimit) {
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
    const metric = extractPositionalArgs(subArgs.slice(1))[0] || 'passrate';
    return buildRemoteTrendsTable(metric, analytics.runs || []);
  }
  if (sub === 'files') {
    return buildRemoteFilesTable(analytics.files || [], subArgs);
  }
  if (sub === 'tests') {
    return buildRemoteTestsTable(analytics.tests || [], subArgs);
  }
  return null;
}

/**
 * Returns the empty-state message and export entity name for a remote analytics
 * subcommand, matching the local DuckDB analytics wording.
 *
 * @param {string} sub - Analytics subcommand.
 * @param {string} [trendMetric] - Resolved trend metric ("passrate" or "duration").
 * @returns {{ emptyMessage: string, entityName: string }} Display strings for handleDataset.
 */
function remoteAnalyticsDisplayMeta(sub, trendMetric) {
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
/**
 * Handles all `zr history` subcommands (runs, projects, health, flaky, regressions, slow, trend, files, tests, report, query, clean).
 * The `runs`, `report`, and `projects` subcommands support `--remote`, which queries the
 * configured remote server (credentials from `--server-url`/`--api-key` flags, env vars, or
 * Zen config) without requiring a local `history.db` or the DuckDB engine; when `--remote`
 * is requested but credentials are missing, a warning is printed and local history is used.
 *
 * @param {string[]} subArgs - Command line sub-arguments passed to history.
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @returns {Promise<void>}
 */
export async function handleHistory(subArgs, cwd = process.cwd()) {
  const historyDir = getReportOutputDir();
  const runsDirPath = resolve(cwd, historyDir, 'runs');
  // Bare flags (e.g. `zr history --remote`, `zr history --all`) target the default `runs` subcommand.
  const firstArg = subArgs[0];
  const sub = !firstArg || firstArg.startsWith('-') ? 'runs' : firstArg;

  if (sub === 'report') {
    const useRemote = subArgs.includes('--remote');
    const { remoteConfig, missing } = useRemote
      ? resolveRemoteBrowseOnce(subArgs, cwd, historyDir)
      : { remoteConfig: null, missing: [] };
    if (useRemote && !remoteConfig) {
      // Warn instead of silently generating the report from local history.
      console.warn(remoteFallbackWarning(missing));
    }
    if (remoteConfig) {
      const { RemoteHistoryStore } = await import('../../dist/index.js');
      const remoteStore = new RemoteHistoryStore({ ...remoteConfig, outputDir: historyDir });
      try {
        const { projectId, windowSize, executionEnvironment, testEnvironment } =
          parseHistoryQueryOptions(subArgs);
        const historyData = await remoteStore.getHistoryData(windowSize, {
          projectId,
          executionEnvironment,
          testEnvironment,
        });
        syncHistoryArtifacts(historyData, historyDir, cwd);
        return;
      } finally {
        await remoteStore.close();
      }
    }

    // Local report generation reads history.db; remote mode queries the server
    // directly and never needs it — healthy remote setups keep every run
    // server-side, so the database may not exist at all (runs are only written
    // locally when a remote upload fails and fallbackToLocal kicks in).
    const dbPath = resolve(cwd, historyDir, 'history.db');
    if (!existsSync(dbPath)) {
      if (useRemote) {
        throw new Error(
          `${capitalizeFirst(missingCredentialsClause(missing))}, and no local history database exists at "${historyDir}/history.db". Set "history.serverUrl" and "history.apiKey" in your Zen config, or the ZEN_SERVER_URL and ZEN_SERVER_API_KEY environment variables, or pass --server-url and --api-key to build history.json from a remote server.`
        );
      }
      throw new Error(
        `SQLite history database not found at "${historyDir}/history.db". Local report generation requires the local SQLite engine — run "zr history report --remote" to build history.json from the configured remote server instead.`
      );
    }

    const { SqliteHistoryStore } = await import('../../dist/index.js');
    const store = new SqliteHistoryStore({
      dbPath,
      autoMigrate: false,
    });
    try {
      const { projectId, windowSize, executionEnvironment, testEnvironment } =
        parseHistoryQueryOptions(subArgs);
      const historyData = await store.getHistoryData(windowSize, {
        projectId,
        executionEnvironment,
        testEnvironment,
      });
      syncHistoryArtifacts(historyData, historyDir, cwd);
      return;
    } finally {
      await store.close();
    }
  }

  if (sub === 'health') {
    const { remoteConfig, missing } = resolveRemoteBrowseOnce(subArgs, cwd, historyDir);
    if (!remoteConfig) {
      console.error(
        `✗ ${capitalizeFirst(missingCredentialsClause(missing))} — cannot check server availability. Set "history.serverUrl" and "history.apiKey" in your Zen config, or the ZEN_SERVER_URL and ZEN_SERVER_API_KEY environment variables, or pass --server-url and --api-key.`
      );
      process.exitCode = 1;
      return;
    }
    const rawTimeout = getFlagValue(subArgs, '--timeout');
    let timeoutSeconds = 5;
    if (rawTimeout !== undefined) {
      timeoutSeconds = Number.parseInt(rawTimeout, 10);
      if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
        console.error(
          `✗ Invalid value for --timeout: "${rawTimeout}". Expected a positive integer.`
        );
        process.exitCode = 1;
        return;
      }
      if (timeoutSeconds > 300) {
        console.error(
          `✗ Invalid value for --timeout: "${rawTimeout}". Expected a timeout of 300 seconds or less.`
        );
        process.exitCode = 1;
        return;
      }
    }
    const result = await pingRemoteHealth(remoteConfig.serverUrl, timeoutSeconds * 1000);
    const serverUrl = remoteConfig.serverUrl.replace(/\/+$/, '');
    if (result.ok) {
      console.log(
        `✓ Remote server available at ${serverUrl} (HTTP ${result.status}, ${result.elapsedMs}ms).`
      );
    } else if (result.timedOut) {
      console.error(`✗ Remote server did not respond within ${timeoutSeconds}s at ${serverUrl}.`);
      process.exitCode = 1;
    } else if (result.status !== null) {
      console.error(
        `✗ Remote server responded with HTTP ${result.status} at ${serverUrl} (${result.elapsedMs}ms).`
      );
      process.exitCode = 1;
    } else {
      console.error(`✗ Remote server unreachable at ${serverUrl}: ${result.error}`);
      process.exitCode = 1;
    }
    return;
  }

  if (sub === 'clean') {
    const dbPath = resolve(cwd, historyDir, 'history.db');
    if (!existsSync(dbPath)) {
      throw new Error(
        `SQLite history database not found at "${historyDir}/history.db". Clean is supported for local SQLite engine only.`
      );
    }

    const isAll = subArgs.includes('--all');
    const isDryRun = subArgs.includes('--dry-run');
    const isYes = subArgs.includes('--yes') || subArgs.includes('-y');
    const isVacuumExplicit = subArgs.includes('--vacuum');
    const isNoVacuum = subArgs.includes('--no-vacuum');
    const vacuumOption = isVacuumExplicit ? true : isNoVacuum ? false : undefined;

    const recentIdx = subArgs.indexOf('--recent');
    const keepIdx = subArgs.indexOf('--keep');
    const runIdIdx = subArgs.indexOf('--run-id');
    const runNameIdx = subArgs.indexOf('--run-name');

    let recent = recentIdx >= 0 ? parseInt(subArgs[recentIdx + 1], 10) : undefined;
    let keep = keepIdx >= 0 ? parseInt(subArgs[keepIdx + 1], 10) : undefined;
    let runId = runIdIdx >= 0 ? subArgs[runIdIdx + 1] : undefined;
    let runName = runNameIdx >= 0 ? subArgs[runNameIdx + 1] : undefined;
    let selectedRunIds = undefined;
    let selectedSrNumbers = undefined;
    const srMap = {};
    const runDetailMap = new Map();

    if (recent !== undefined && (isNaN(recent) || recent <= 0)) {
      throw new Error('Invalid value for --recent: must be a positive integer.');
    }
    if (keep !== undefined && (isNaN(keep) || keep < 0)) {
      throw new Error('Invalid value for --keep: must be a non-negative integer.');
    }
    if (runId !== undefined && !runId.trim()) {
      throw new Error('Invalid value for --run-id: run ID cannot be empty.');
    }
    if (runName !== undefined && !runName.trim()) {
      throw new Error('Invalid value for --run-name: run name cannot be empty.');
    }

    const { SqliteHistoryStore } = await import('../../dist/index.js');
    const store = new SqliteHistoryStore({
      dbPath,
      autoMigrate: false,
    });

    try {
      // If no target options provided, launch interactive selection
      const hasExplicitTarget =
        isAll || recent !== undefined || keep !== undefined || runId || runName;
      if (!hasExplicitTarget) {
        if (!process.stdin.isTTY) {
          throw new Error(
            'Usage: zr history clean [--all] [--recent <N>] [--keep <N>] [--run-id <ID>] [--run-name <NAME>] [--dry-run] [-y|--yes]'
          );
        }

        const availableRuns = await store.listRuns();
        if (availableRuns.length === 0) {
          console.log('ℹ No historic runs found to clean.');
          return;
        }

        console.log('\nSelect runs to delete:\n');
        const columns = [
          'run_name',
          'executor_name',
          'started_at',
          'git_branch',
          'run_files',
          'run_total',
          'pass_rate',
        ];
        const rows = availableRuns.map((r) => ({
          run_name: r.run_name || r.run_id,
          executor_name: r.executor_name || r.executor_email || '—',
          started_at: r.started_at,
          git_branch: r.git_branch || '—',
          run_files: r.run_files ?? 0,
          run_total: r.run_total ?? 0,
          pass_rate: r.pass_rate !== null && r.pass_rate !== undefined ? `${r.pass_rate}%` : '—',
        }));

        availableRuns.forEach((r) => runDetailMap.set(r.run_id, r));

        const pageSize = 20;
        let selectedIndices = [];
        let currentOffset = 0;

        if (availableRuns.length <= pageSize) {
          printTable({ columns, rows }, 'No runs found.', 'runs');
          const selection = await p.text({
            message: 'Enter Sr. No.(s) to delete (Esc to cancel):',
            placeholder: 'e.g. 1, 1-3, 2, 5-8, 12, all',
          });

          if (
            p.isCancel(selection) ||
            !selection.trim() ||
            selection.trim().toLowerCase() === 'q'
          ) {
            console.log('Action canceled.');
            return;
          }

          selectedIndices = parseRangeSelection(selection.trim(), availableRuns.length);
          if (selectedIndices.length === 0) {
            console.error(
              `✗ Invalid selection: "${selection}". Expected comma-separated numbers or ranges between 1 and ${availableRuns.length}.`
            );
            process.exitCode = 1;
            return;
          }
        } else {
          // Paged interactive selection loop
          let selectionMade = false;

          while (!selectionMade) {
            const pageRows = rows.slice(currentOffset, currentOffset + pageSize);
            printTable({ columns, rows: pageRows }, 'No runs found.', 'runs', {
              offset: currentOffset,
              totalCount: availableRuns.length,
            });

            const currentEnd = currentOffset + pageRows.length;
            const remaining = availableRuns.length - currentEnd;
            const hasNext = remaining > 0;
            const hasPrev = currentOffset > 0;

            const menuOptions = [
              {
                value: 'enter',
                label: 'Enter run numbers to delete',
                hint: 'e.g. 1, 1-3, 2, 5-8, all',
              },
              ...(hasNext ? [{ value: 'next', label: 'Next page' }] : []),
              ...(hasPrev ? [{ value: 'prev', label: 'Previous page' }] : []),
              { value: 'all', label: 'Show all runs' },
              { value: 'cancel', label: 'Cancel' },
            ];

            console.log('');
            const action = await p.select({
              message: 'What would you like to do? (Esc to cancel)',
              options: menuOptions,
            });

            if (p.isCancel(action) || action === 'cancel') {
              console.log('Action canceled.');
              return;
            }

            if (action === 'next') {
              currentOffset += pageSize;
              continue;
            }

            if (action === 'prev') {
              currentOffset = Math.max(0, currentOffset - pageSize);
              continue;
            }

            if (action === 'all') {
              printTable({ columns, rows }, 'No runs found.', 'runs');
              const sel = await p.text({
                message: 'Enter Sr. No.(s) to delete (Esc to cancel):',
                placeholder: 'e.g. 1, 1-3, 2, 5-8, all',
              });
              if (p.isCancel(sel) || !sel.trim() || sel.trim().toLowerCase() === 'q') {
                console.log('Action canceled.');
                return;
              }
              selectedIndices = parseRangeSelection(sel.trim(), availableRuns.length);
              if (selectedIndices.length === 0) {
                console.error(
                  `✗ Invalid selection: "${sel}". Expected numbers or ranges between 1 and ${availableRuns.length}.`
                );
                process.exitCode = 1;
                return;
              }
              selectionMade = true;
              break;
            }

            const sel = await p.text({
              message: 'Enter Sr. No.(s) to delete (Esc to cancel):',
              placeholder: 'e.g. 1, 1-3, 2, 5-8, all',
            });
            if (p.isCancel(sel) || !sel.trim() || sel.trim().toLowerCase() === 'q') {
              console.log('Action canceled.');
              return;
            }
            selectedIndices = parseRangeSelection(sel.trim(), availableRuns.length);
            if (selectedIndices.length === 0) {
              console.error(
                `✗ Invalid selection: "${sel}". Expected comma-separated numbers or ranges between 1 and ${availableRuns.length}.\n`
              );
              continue;
            }

            selectionMade = true;
          }
        }

        selectedIndices.forEach((idx) => {
          srMap[availableRuns[idx - 1].run_id] = idx;
        });
        selectedRunIds = selectedIndices.map((idx) => availableRuns[idx - 1].run_id);
        selectedSrNumbers = selectedIndices;
      }

      // First preview target runs with dry run
      let preview;
      try {
        preview = await store.cleanHistory({
          all: isAll,
          recent,
          keep,
          runId,
          runIds: selectedRunIds,
          runName,
          dryRun: true,
          outputDir: resolve(cwd, historyDir),
        });
      } catch (err) {
        if (err?.conflictingRuns && err.conflictingRuns.length > 1) {
          console.error(
            `\n✗ Found ${err.conflictingRuns.length} runs with the name "${runName}". Ambiguous target:\n`
          );
          const columns = [
            'run_name',
            'executor_name',
            'started_at',
            'git_branch',
            'run_files',
            'run_total',
            'pass_rate',
          ];
          const rows = err.conflictingRuns.map((r) => ({
            run_name: r.run_name || r.run_id,
            executor_name: r.executor_name || r.executor_email || '—',
            started_at: r.started_at,
            git_branch: r.git_branch || '—',
            run_files: r.run_files ?? 0,
            run_total: r.run_total ?? 0,
            pass_rate: r.pass_rate !== null && r.pass_rate !== undefined ? `${r.pass_rate}%` : '—',
          }));
          printTable({ columns, rows }, 'No runs found.', 'conflicting runs');

          if (!process.stdin.isTTY) {
            console.error(
              `\nPlease specify the unique run ID using: npx zr history clean --run-id <ID>\n`
            );
            process.exitCode = 1;
            return;
          }

          // Interactive number selection
          const selection = await p.text({
            message: 'Enter Sr. No.(s) to delete (Esc to cancel):',
            placeholder: 'e.g. 1, 1-3, 2, 4-6, all',
          });

          if (
            p.isCancel(selection) ||
            !selection.trim() ||
            selection.trim().toLowerCase() === 'q'
          ) {
            console.log('Action canceled.');
            return;
          }

          err.conflictingRuns.forEach((r) => runDetailMap.set(r.run_id, r));

          const selectedIndices = parseRangeSelection(selection.trim(), err.conflictingRuns.length);
          if (selectedIndices.length === 0) {
            console.error(
              `✗ Invalid selection: "${selection}". Expected comma-separated numbers or ranges between 1 and ${err.conflictingRuns.length}.`
            );
            process.exitCode = 1;
            return;
          }

          selectedIndices.forEach((idx) => {
            srMap[err.conflictingRuns[idx - 1].run_id] = idx;
          });
          selectedRunIds = selectedIndices.map((idx) => err.conflictingRuns[idx - 1].run_id);
          selectedSrNumbers = selectedIndices;
          runName = undefined;

          // Now re-run preview for the selected run IDs
          preview = await store.cleanHistory({
            runIds: selectedRunIds,
            dryRun: true,
            outputDir: resolve(cwd, historyDir),
          });
        } else {
          throw err;
        }
      }

      if (preview.deletedRunIds.length === 0) {
        console.log('ℹ No matching runs found to clean.');
        return;
      }

      if (preview.deletedRunIds.length > 0) {
        const missingIds = preview.deletedRunIds.filter((id) => !runDetailMap.has(id));
        if (missingIds.length > 0) {
          try {
            const placeholders = missingIds.map(() => '?').join(',');
            const rows = store.db
              .prepare(
                `SELECT run_id, run_name, started_at FROM history_runs WHERE run_id IN (${placeholders})`
              )
              .all(...missingIds);
            rows.forEach((r) => runDetailMap.set(r.run_id, r));
          } catch {
            /* ignore lookup errors */
          }
        }
      }

      console.log(
        `\nTargeted ${preview.deletedRunIds.length} run(s) (${preview.deletedTestCases} test executions, ${preview.deletedAttachments} attachment file(s)):`
      );
      for (const id of preview.deletedRunIds) {
        const srPrefix = srMap[id] ? `[#${srMap[id]}] ` : '';
        const runDetail = runDetailMap.get(id);
        const nameStr = runDetail?.run_name ? `"${runDetail.run_name}" ` : '';
        const startedAtStr = runDetail?.started_at
          ? `(started: ${formatDate(runDetail.started_at)}) `
          : '';
        console.log(`  - ${srPrefix}${nameStr}${startedAtStr}[ID: ${id}]`);
      }

      if (isDryRun) {
        console.log('\n[Dry Run] No data or files were deleted.');
        return;
      }

      if (!isYes) {
        const srDesc =
          selectedSrNumbers && selectedSrNumbers.length > 0
            ? `Sr. No.(s) [${selectedSrNumbers.join(', ')}] (${preview.deletedRunIds.length} runs)`
            : `these ${preview.deletedRunIds.length} run(s)`;
        const confirmed = await p.confirm({
          message: `Are you sure you want to delete ${srDesc} and their attachments?`,
          initialValue: false,
        });
        if (p.isCancel(confirmed) || !confirmed) {
          console.log('Action canceled.');
          return;
        }
      }

      const result = await store.cleanHistory({
        all: isAll,
        recent,
        keep,
        runId,
        runIds: selectedRunIds,
        runName,
        dryRun: false,
        outputDir: resolve(cwd, historyDir),
        vacuum: vacuumOption,
      });

      const vacuumNote = result.vacuumed ? ' Database repacked with VACUUM.' : '';
      console.log(
        `✓ Successfully deleted ${result.deletedRunIds.length} run(s), ${result.deletedTestCases} test execution(s), and ${result.deletedAttachments} attachment file(s).${vacuumNote}`
      );

      // Refresh history.json and index.html embeddings if history.json exists so static reports don't have stale deleted runs
      const historyJsonPath = resolve(cwd, historyDir, 'history.json');
      if (existsSync(historyJsonPath)) {
        try {
          const freshHistory = await store.getHistoryData();
          syncHistoryArtifacts(freshHistory, historyDir, cwd);
        } catch {
          /* ignore report sync errors */
        }
      }

      // Check if the currently displayed run in index.html was deleted and auto-regenerate
      const reportDirPath = resolve(cwd, historyDir);
      const indexPath = resolve(reportDirPath, 'index.html');
      if (existsSync(indexPath)) {
        try {
          const indexHtmlContent = readFileSync(indexPath, 'utf8');
          const dataMatch = indexHtmlContent.match(
            /<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/
          );
          let wasActiveRunDeleted = isAll;
          if (!wasActiveRunDeleted && dataMatch && dataMatch[1]) {
            try {
              const parsed = JSON.parse(dataMatch[1]);
              const embeddedName = parsed?.testRun?.testRunName;
              const embeddedTime = parsed?.testRun?.summary?.startTime;

              // Check if any deleted run ID matches the embedded run's start time and slugified name
              if (embeddedTime && embeddedName) {
                const slug = embeddedName
                  .toLowerCase()
                  .trim()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-+|-+$/g, '');
                const expectedPrefix = `${embeddedTime.replace(/[:.]/g, '-')}__${slug}`;
                wasActiveRunDeleted = result.deletedRunIds.some(
                  (id) => id === expectedPrefix || id.startsWith(`${expectedPrefix}__shard`)
                );
              }
            } catch {
              /* ignore parse error */
            }
          }

          if (wasActiveRunDeleted) {
            const remainingRuns = await store.listRuns(1);
            if (remainingRuns.length > 0) {
              const newLatestRunId = remainingRuns[0].run_id;
              const newReportData = await store.getRunReport(newLatestRunId);
              if (newReportData) {
                const { updateReportHtmlFiles } = await import('../../dist/index.js');
                const updated = updateReportHtmlFiles(reportDirPath, newReportData);
                if (updated) {
                  console.log(
                    `✓ Updated ${historyDir}/index.html to display latest remaining run "${newReportData.testRun.testRunName}".`
                  );
                }
              }
            } else {
              console.log(
                `ℹ All historical runs removed. Next test execution will generate a fresh report.`
              );
            }
          }
        } catch {
          /* ignore html sync errors */
        }
      }
    } finally {
      await store.close();
    }

    return;
  }

  const isAllFlag = subArgs.includes('--all');
  const limitArgIdx = subArgs.indexOf('--limit');
  const explicitLimit = limitArgIdx >= 0 ? parseInt(subArgs[limitArgIdx + 1], 10) : undefined;
  const isExplicitInteractive = subArgs.includes('--interactive');
  const isInteractiveSession =
    isExplicitInteractive ||
    Boolean(
      process.stdin.isTTY && process.stdout.isTTY && !isAllFlag && explicitLimit === undefined
    );

  // Parse export flag: --export [optionalPath] or -e [optionalPath]
  let isExport = false;
  let exportTargetPath;
  const exportIdx = subArgs.findIndex((a) => a === '--export' || a === '-e');
  if (exportIdx >= 0) {
    isExport = true;
    const nextArg = subArgs[exportIdx + 1];
    if (nextArg && !nextArg.startsWith('-')) {
      exportTargetPath = nextArg;
    }
  }

  /**
   * Helper to handle table display and optional CSV export.
   *
   * @param {object} table - Object containing columns and rows.
   * @param {string} emptyMessage - Empty table fallback message.
   * @param {string} entityName - Entity name for count/filenames.
   * @param {object} [opts] - Pagination options.
   * @returns {Promise<void>}
   */
  const handleDataset = async (table, emptyMessage, entityName, opts = {}) => {
    let rowsToExport = table.rows || [];
    if (!isAllFlag && opts.limit !== undefined) {
      rowsToExport = rowsToExport.slice(0, opts.limit);
    }

    await printPaginatedTable(table, emptyMessage, entityName, {
      ...opts,
      fromMenu: isExplicitInteractive,
    });

    if (isExport) {
      const defaultFilename = generateExportFilename(entityName.replace(/\s+/g, '-'));
      exportTableToCsv(
        { columns: table.columns, rows: rowsToExport },
        defaultFilename,
        exportTargetPath,
        historyDir,
        cwd
      );
    }
  };

  // Project discovery (zr history projects): mirrors the dashboard /api/projects route so
  // CLI-only users can enumerate project IDs. Both stores implement getProjects(), so local
  // SQLite and remote servers list projects identically — and neither path needs DuckDB.
  if (sub === 'projects') {
    const useRemote = subArgs.includes('--remote');
    const { remoteConfig, missing } = useRemote
      ? resolveRemoteBrowseOnce(subArgs, cwd, historyDir)
      : { remoteConfig: null, missing: [] };
    if (useRemote && !remoteConfig) {
      console.warn(remoteFallbackWarning(missing));
    }

    let projects;
    if (remoteConfig) {
      const { RemoteHistoryStore } = await import('../../dist/index.js');
      const remoteStore = new RemoteHistoryStore({ ...remoteConfig, outputDir: historyDir });
      try {
        projects = await remoteStore.getProjects();
      } finally {
        await remoteStore.close();
      }
    } else {
      const dbPath = resolve(cwd, historyDir, 'history.db');
      if (!existsSync(dbPath)) {
        throw new Error(
          `SQLite history database not found at "${historyDir}/history.db". Local project discovery requires history.db — run "zr history projects --remote" to list projects from the configured remote server instead.`
        );
      }
      const { SqliteHistoryStore } = await import('../../dist/index.js');
      const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
      try {
        projects = await store.getProjects();
      } finally {
        await store.close();
      }
    }

    const columns = ['project_id', 'project_name', 'run_count', 'last_run_at', 'last_run_status'];
    const rows = projects.map((pr) => ({
      project_id: pr.projectId,
      project_name: pr.projectName,
      run_count: pr.runCount,
      last_run_at: pr.lastRunAt,
      last_run_status: pr.lastRunStatus,
    }));
    printTable({ columns, rows }, 'No projects found.', 'projects');
    return;
  }

  // Remote runs query: served before DuckDB opens so remote-only setups (fresh CI
  // checkouts without @duckdb/node-api and without a local history.db) can browse the
  // server. When --remote is requested but credentials are missing, warn and fall
  // through to the local DuckDB path instead of failing silently.
  if (sub === 'runs' && subArgs.includes('--remote')) {
    const { remoteConfig, missing } = resolveRemoteBrowseOnce(subArgs, cwd, historyDir);
    if (remoteConfig) {
      const { RemoteHistoryStore } = await import('../../dist/index.js');
      const remoteStore = new RemoteHistoryStore({ ...remoteConfig, outputDir: historyDir });
      try {
        const { projectId, windowSize, executionEnvironment, testEnvironment } =
          parseHistoryQueryOptions(subArgs);
        const history = await remoteStore.getHistoryData(windowSize, {
          projectId,
          executionEnvironment,
          testEnvironment,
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
        const rows = (history.runs || []).map((r) => ({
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
        await handleDataset({ columns, rows }, 'No historic test runs found.', 'runs', {
          all: isAllFlag,
          limit: explicitLimit,
          interactive: isInteractiveSession && !isExport,
        });
      } finally {
        await remoteStore.close();
      }
      return;
    }
    console.warn(remoteFallbackWarning(missing));
  }

  // Remote analytics (flaky, regressions, slow, trends, files, tests): the remote
  // server computes these aggregates in /api/v1/history, so they render without
  // DuckDB or a local history.db. When --remote is requested but credentials are
  // missing, or the server does not expose /api/v1/history, warn and fall through
  // to the local DuckDB path instead of failing silently.
  if (subArgs.includes('--remote') && REMOTE_ANALYTICS_SUBS.includes(sub)) {
    const { remoteConfig, missing } = resolveRemoteBrowseOnce(subArgs, cwd, historyDir);
    if (remoteConfig) {
      const { RemoteHistoryStore } = await import('../../dist/index.js');
      const remoteStore = new RemoteHistoryStore({ ...remoteConfig, outputDir: historyDir });
      try {
        const { projectId, windowSize, executionEnvironment, testEnvironment } =
          parseHistoryQueryOptions(subArgs);
        const analytics = await remoteStore.getHistoryAnalytics(windowSize, {
          projectId,
          executionEnvironment,
          testEnvironment,
        });
        if (analytics) {
          const slowLimit = sub === 'slow' ? resolveSlowLimit(subArgs) : undefined;
          const trendMetric =
            sub === 'trend' || sub === 'trends'
              ? extractPositionalArgs(subArgs.slice(1))[0] || 'passrate'
              : undefined;
          const remoteTable = buildRemoteAnalyticsTable(sub, analytics, subArgs, slowLimit);
          if (remoteTable) {
            const { emptyMessage, entityName } = remoteAnalyticsDisplayMeta(sub, trendMetric);
            await handleDataset(remoteTable, emptyMessage, entityName, {
              all: isAllFlag,
              limit: sub === 'slow' ? slowLimit : explicitLimit,
              interactive: isInteractiveSession && !isExport,
            });
            return;
          }
        } else {
          console.warn(
            '⚠ Remote server does not expose /api/v1/history analytics — falling back to local history. Query local history.db instead, or upgrade the Zen Server.'
          );
        }
      } finally {
        await remoteStore.close();
      }
    } else {
      console.warn(remoteFallbackWarning(missing));
    }
    // Fall through to the local DuckDB analytics path.
  }

  findRunFiles(runsDirPath, historyDir);
  checkDatabaseSizeWarning(historyDir, cwd);

  const conn = await openDuckDb();
  await setupHistorySource(conn, historyDir, cwd);

  const { projectId, executionEnvironment, testEnvironment } = parseHistoryQueryOptions(subArgs);
  const scopeFilters = { projectId, executionEnvironment, testEnvironment };

  try {
    switch (sub) {
      case 'runs': {
        const scopedRuns = scopeHistorySql(RUNS_SQL, scopeFilters);
        await handleDataset(
          await runQuery(conn, scopedRuns.sql, scopedRuns.params),
          'No historic test runs found.',
          'runs',
          {
            all: isAllFlag,
            limit: explicitLimit,
            interactive: isInteractiveSession && !isExport,
          }
        );
        break;
      }

      case 'flaky': {
        const scopedFlaky = scopeHistorySql(FLAKY_SQL, scopeFilters);
        await handleDataset(
          await runQuery(conn, scopedFlaky.sql, scopedFlaky.params),
          'No flaky tests found.',
          'flaky tests',
          {
            all: isAllFlag,
            limit: explicitLimit,
            interactive: isInteractiveSession && !isExport,
          }
        );
        break;
      }

      case 'regressions': {
        const scopedRegressions = scopeHistorySql(REGRESSIONS_SQL, scopeFilters);
        await handleDataset(
          await runQuery(conn, scopedRegressions.sql, scopedRegressions.params),
          'No test regressions found.',
          'regressions',
          { all: isAllFlag, limit: explicitLimit, interactive: isInteractiveSession && !isExport }
        );
        break;
      }

      case 'slow': {
        const rawLimit =
          limitArgIdx >= 0
            ? subArgs[limitArgIdx + 1]
            : /^\d+$/.test(subArgs[1] || '')
              ? subArgs[1]
              : '10';
        const limit = Math.max(1, parseInt(rawLimit, 10) || 10);
        const scopedSlow = scopeHistorySql(SLOW_SQL, scopeFilters);
        const table = await runQuery(conn, scopedSlow.sql, [...scopedSlow.params, limit]);
        await handleDataset(table, 'No slow tests found.', 'slow tests', {
          all: isAllFlag,
          limit,
          interactive: isInteractiveSession && !isExport,
        });
        break;
      }

      case 'trend':
      case 'trends': {
        const positionalArgs = extractPositionalArgs(subArgs.slice(1));
        const trendMetric = positionalArgs[0] || 'passrate';
        if (trendMetric !== 'passrate' && trendMetric !== 'duration') {
          throw new Error(
            `Unknown trend metric "${trendMetric}". Available metrics: "passrate", "duration".`
          );
        }
        if (trendMetric === 'duration') {
          const scopedDuration = scopeHistorySql(DURATION_TREND_SQL, scopeFilters);
          const queryRes = await runQuery(conn, scopedDuration.sql, scopedDuration.params);
          const transformedRows = (queryRes.rows || []).map((r) => {
            let deltaStr = '-';
            if (r.raw_delta !== null && r.raw_delta !== undefined) {
              if (r.raw_delta > 0) {
                deltaStr = `+${formatDuration(r.raw_delta)}`;
              } else if (r.raw_delta < 0) {
                deltaStr = `-${formatDuration(Math.abs(r.raw_delta))}`;
              }
            }
            return {
              run_name: r.run_name,
              started_at: r.started_at,
              duration_ms: r.duration_ms,
              delta: deltaStr,
            };
          });

          const durationTable = {
            columns: ['run_name', 'started_at', 'duration_ms', 'delta'],
            rows: transformedRows,
          };

          await handleDataset(durationTable, 'No duration trend data found.', 'duration trend', {
            all: isAllFlag,
            limit: explicitLimit,
            interactive: isInteractiveSession && !isExport,
          });
        } else {
          const scopedTrend = scopeHistorySql(TREND_SQL, scopeFilters);
          await handleDataset(
            await runQuery(conn, scopedTrend.sql, scopedTrend.params),
            'No trend data found.',
            'pass rate trend',
            {
              all: isAllFlag,
              limit: explicitLimit,
              interactive: isInteractiveSession && !isExport,
            }
          );
        }
        break;
      }

      case 'files': {
        const fileFilters = { ...parseDatasetFilters(subArgs), ...scopeFilters };
        const fileQuery = buildFilesSummarySql(fileFilters);
        await handleDataset(
          await runQuery(conn, fileQuery.sql, fileQuery.params),
          'No spec files history found.',
          'spec files',
          { all: isAllFlag, limit: explicitLimit, interactive: isInteractiveSession && !isExport }
        );
        break;
      }

      case 'tests': {
        const testFilters = { ...parseDatasetFilters(subArgs), ...scopeFilters };
        const testQuery = buildTestsSummarySql(testFilters);
        await handleDataset(
          await runQuery(conn, testQuery.sql, testQuery.params),
          'No test history found.',
          'tests',
          { all: isAllFlag, limit: explicitLimit, interactive: isInteractiveSession && !isExport }
        );
        break;
      }

      case 'query': {
        const queryArgs = extractPositionalArgs(subArgs.slice(1));
        const sqlText = queryArgs.join(' ').trim();
        if (!sqlText) {
          throw new Error('Usage: zr history query "<SQL>"');
        }
        const usesFrom = /\bfrom\b/i.test(sqlText);
        let sql = sqlText;
        if (!usesFrom) {
          if (/^\s*select\b/i.test(sqlText)) {
            // User wrote: SELECT <cols> WHERE ... (missing FROM history_src)
            const clauseMatch = sqlText.match(/\b(where|group\s+by|having|order\s+by|limit)\b/i);
            if (clauseMatch && clauseMatch.index !== undefined) {
              const idx = clauseMatch.index;
              sql = `${sqlText.slice(0, idx).trimEnd()} FROM ${SRC} ${sqlText.slice(idx)}`;
            } else {
              sql = `${sqlText} FROM ${SRC}`;
            }
          } else {
            // User wrote bare clauses: WHERE ... or ORDER BY ...
            sql = `SELECT * FROM ${SRC} ${sqlText}`;
          }
        }
        try {
          const result = await runQuery(conn, sql);
          await handleDataset(result, 'No matching records found.', 'records', {
            all: isAllFlag,
            limit: explicitLimit,
            interactive: isInteractiveSession && !isExport,
          });
        } catch (e) {
          throw new Error(`Query failed: ${e?.message || e}`, { cause: e });
        }
        break;
      }

      case 'vacuum': {
        const dbPath = resolve(cwd, historyDir, 'history.db');
        if (!existsSync(dbPath)) {
          throw new Error(
            `SQLite history database not found at "${historyDir}/history.db". Vacuum is supported for local SQLite engine only.`
          );
        }
        const { SqliteHistoryStore } = await import('../../dist/index.js');
        const store = new SqliteHistoryStore({
          dbPath,
          autoMigrate: false,
        });
        try {
          console.log(`Repacking ${historyDir}/history.db using VACUUM to reclaim free space...`);
          await store.vacuum();
          console.log(`✓ Database successfully repacked and optimized.`);
        } finally {
          await store.close();
        }
        break;
      }

      case 'migrate': {
        const clean = subArgs.includes('--clean');
        const dbPath = resolve(cwd, historyDir, 'history.db');
        const { migrateJsonlToSqlite } = await import('../../dist/index.js');
        console.log(`Migrating historical JSONL runs to SQLite (${historyDir}/history.db)...`);
        const result = await migrateJsonlToSqlite({
          runsDir: runsDirPath,
          dbPath,
          deleteSourceFiles: clean,
        });
        console.log(
          `✓ Migrated ${result.migratedRuns} runs (${result.migratedTestCases} test executions) in ${result.durationMs}ms. Skipped ${result.skippedRuns} already migrated runs.`
        );
        if (clean) {
          if (result.totalFiles > 0) {
            console.log(`✓ Cleaned up source JSONL files.`);
          } else {
            console.log(`ℹ No legacy JSONL files found to clean up.`);
          }
        }
        break;
      }

      case 'upload': {
        const dbPath = resolve(cwd, historyDir, 'history.db');
        if (!existsSync(dbPath)) {
          console.log(`No local SQLite history database found at "${historyDir}/history.db".`);
          return;
        }

        const getArgValue = (flag) => {
          const idx = subArgs.indexOf(flag);
          return idx !== -1 && idx + 1 < subArgs.length ? subArgs[idx + 1] : undefined;
        };

        let configRemote = {};
        try {
          const projectConfig = loadZenConfig(cwd, cwd);
          const cachedConfigPath = resolve(cwd, historyDir, '.zen-config.json');
          const zenConfig =
            projectConfig ??
            (existsSync(cachedConfigPath)
              ? JSON.parse(readFileSync(cachedConfigPath, 'utf-8'))
              : null);
          if (zenConfig?.history?.mode === 'remote') {
            configRemote = zenConfig.history;
          }
        } catch {
          /* ignore config read errors */
        }

        let serverUrl =
          getArgValue('--server-url') || process.env.ZEN_SERVER_URL || configRemote.serverUrl;
        let apiKey =
          getArgValue('--api-key') || process.env.ZEN_SERVER_API_KEY || configRemote.apiKey;
        const projectId =
          getArgValue('--project-id') || process.env.ZEN_PROJECT_ID || configRemote.projectId;

        if (!serverUrl) {
          const inputUrl = await p.text({
            message: 'Remote server URL (Esc to cancel):',
            placeholder: 'https://zen.example.com',
          });
          if (p.isCancel(inputUrl) || !inputUrl.trim()) {
            console.log('Action canceled.');
            return;
          }
          serverUrl = inputUrl.trim();
        }

        if (!apiKey) {
          const inputKey = await p.password({
            message: 'Remote API key (Esc to cancel):',
          });
          if (p.isCancel(inputKey) || !inputKey.trim()) {
            console.log('Action canceled.');
            return;
          }
          apiKey = inputKey.trim();
        }

        const { SqliteHistoryStore, uploadLocalRunsToRemote } = await import('../../dist/index.js');
        const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
        let availableRuns = [];
        try {
          await store.init();
          availableRuns = await store.listRuns();
        } finally {
          await store.close();
        }

        if (availableRuns.length === 0) {
          console.log('No local runs found to upload.');
          return;
        }

        const columns = [
          'run_name',
          'executor_name',
          'started_at',
          'git_branch',
          'run_files',
          'run_total',
          'pass_rate',
        ];
        const rows = availableRuns.map((r) => ({
          run_name: r.run_name || r.run_id,
          executor_name: r.executor_name || r.executor_email || '—',
          started_at: r.started_at,
          git_branch: r.git_branch || '—',
          run_files: r.run_files ?? 0,
          run_total: r.run_total ?? 0,
          pass_rate: r.pass_rate !== null && r.pass_rate !== undefined ? `${r.pass_rate}%` : '—',
        }));

        printTable({ columns, rows }, 'No runs found.', 'local runs');

        const sel = await p.text({
          message: 'Enter Sr. No.(s) to upload (Esc to cancel):',
          placeholder: 'e.g. 1, 1-3, 2, 5-8, all',
        });
        if (p.isCancel(sel) || !sel.trim() || sel.trim().toLowerCase() === 'q') {
          console.log('Action canceled.');
          return;
        }

        const selectedIndices = parseRangeSelection(sel.trim(), availableRuns.length);
        if (selectedIndices.length === 0) {
          console.error(
            `✗ Invalid selection: "${sel}". Expected numbers or ranges between 1 and ${availableRuns.length}.`
          );
          process.exitCode = 1;
          return;
        }

        const selectedRunIds = selectedIndices.map((idx) => availableRuns[idx - 1].run_id);

        const deleteAfterUpload = await p.confirm({
          message: `Delete ${selectedRunIds.length} run(s) from local SQLite after successful upload?`,
          initialValue: false,
        });
        if (p.isCancel(deleteAfterUpload)) {
          console.log('Action canceled.');
          return;
        }

        console.log(`\nUploading ${selectedRunIds.length} run(s) to ${serverUrl}...`);
        const uploadResult = await uploadLocalRunsToRemote({
          dbPath,
          outputDir: historyDir,
          remoteConfig: {
            mode: 'remote',
            serverUrl,
            apiKey,
            projectId,
          },
          runIds: selectedRunIds,
          deleteAfterUpload,
        });

        console.log(`✓ Uploaded ${uploadResult.uploadedRunIds.length} run(s) successfully.`);
        if (uploadResult.failedRuns.length > 0) {
          console.error(`✗ Failed to upload ${uploadResult.failedRuns.length} run(s):`);
          for (const fail of uploadResult.failedRuns) {
            console.error(`  - ${fail.runId}: ${fail.error}`);
          }
          process.exitCode = 1;
        }
        break;
      }

      default:
        printHelp();
    }
  } finally {
    if (conn) {
      try {
        conn.closeSync();
      } catch {
        /* ignore cleanup error on exit */
      }
    }
  }
}
