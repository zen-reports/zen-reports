import * as p from '@clack/prompts';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';
import {
  checkDatabaseSizeWarning,
  exportTableToCsv,
  formatDate,
  getFlagValue,
  getReportOutputDir,
  loadZenConfig,
  pingRemoteHealth,
  printPaginatedTable,
  printTable,
  resolveRemoteBrowseOnce,
  capitalizeFirst,
  missingCredentialsClause,
} from './common.js';
import { generateExportFilename } from '@zen-reports/zen-core';
import { printHelp } from './help.js';

import {
  extractPositionalArgs,
  parseHistoryQueryOptions,
  parsePositiveLimit,
  parseRangeSelection,
  syncHistoryArtifacts,
} from './history/args.js';
import {
  analyticsDisplayMeta,
  ANALYTICS_SUBS,
  buildAnalyticsTable,
  buildRunsTable,
  remoteFallbackWarning,
  resolveSlowLimit,
  validateTrendMetric,
  warnMissingRemoteFilterFields,
} from './history/analyticsTables.js';

export {
  buildAnalyticsTable,
  extractPositionalArgs,
  parseHistoryQueryOptions,
  parseRangeSelection,
  syncHistoryArtifacts,
};

/** Maps each local history CLI subcommand to the SQLite analytics section it requires. */
const SECTION_FOR_SUB = {
  runs: ['runs'],
  flaky: ['flaky'],
  regressions: ['regressions'],
  slow: ['slowest'],
  trend: ['runs'],
  trends: ['runs'],
  files: ['files'],
  tests: ['tests'],
};

/** Subcommands that operate strictly on the local SQLite database and reject `--remote`. */
const LOCAL_ONLY_MAINTENANCE_SUBS = new Set(['clean', 'vacuum', 'migrate']);

/** Table-producing subcommands that accept and validate `--limit`. */
const TABLE_LIMIT_SUBS = new Set(['projects', 'runs', ...ANALYTICS_SUBS]);

/**
 * Sentinel window size for local analytics when `--window-size` is omitted: SQLite analytics
 * scan the full history instead of the store's 50-run default.
 */
const UNBOUNDED_WINDOW = Number.MAX_SAFE_INTEGER;

/**
 * Re-throws non-network errors and logs a standardized fallback warning for `RemoteNetworkError`.
 *
 * @param {unknown} err - Error caught while querying remote history.
 * @param {typeof Error} RemoteNetworkError - RemoteNetworkError constructor for `instanceof` check.
 * @param {string} label - Dataset label used in the warning (e.g. `"runs"` or `"analytics"`).
 * @returns {void}
 */
function warnRemoteNetworkFallback(err, RemoteNetworkError, label) {
  if (err instanceof RemoteNetworkError || err?.name === 'RemoteNetworkError') {
    const kind = err.kind ?? 'unknown';
    console.warn(
      `⚠ Failed to fetch remote history ${label} (${kind}): ${err.message} — falling back to local history.`
    );
    return;
  }
  throw err;
}

/**
 * Handles all `zr history` subcommands (runs, projects, health, flaky, regressions, slow, trend, files, tests, report, clean).
 * The `runs`, `report`, `projects`, `flaky`, `regressions`, `slow`, `trends`, `files`, and
 * `tests` subcommands support `--remote`, which queries the configured remote server
 * (credentials from `--server-url`/`--api-key` flags, env vars, or Zen config) without requiring
 * a local `history.db`; when `--remote` is requested but credentials are missing, a warning is
 * printed and local history is used. Local analytics are served by the SQLite history store
 * (legacy `runs/*.jsonl` directories are auto-migrated on first use). When a remote `runs` or
 * analytics request fails at the transport level (timeout, unreachable host, or malformed
 * response), a warning is printed and local history is used instead; HTTP project-scope
 * rejections (400/403) are re-thrown. Local-only maintenance commands (`clean`, `vacuum`,
 * `migrate`) reject `--remote`.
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

  if (LOCAL_ONLY_MAINTENANCE_SUBS.has(sub) && subArgs.includes('--remote')) {
    throw new Error(
      `${capitalizeFirst(sub)} is supported for local SQLite history only and does not support "--remote".`
    );
  }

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
        const historyData = await remoteStore.getHistoryData({
          windowSize,
          filters: {
            projectId,
            executionEnvironment,
            testEnvironment,
          },
        });
        syncHistoryArtifacts(historyData, historyDir, cwd);
        const runCount = Array.isArray(historyData?.runs) ? historyData.runs.length : 0;
        console.log(
          `✓ Generated "${historyDir}/history.json" (${runCount} run${runCount === 1 ? '' : 's'}).`
        );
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
      const historyData = await store.getHistoryData({
        windowSize,
        filters: {
          projectId,
          executionEnvironment,
          testEnvironment,
        },
      });
      syncHistoryArtifacts(historyData, historyDir, cwd);
      const runCount = Array.isArray(historyData?.runs) ? historyData.runs.length : 0;
      console.log(
        `✓ Generated "${historyDir}/history.json" (${runCount} run${runCount === 1 ? '' : 's'}).`
      );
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
      try {
        timeoutSeconds = parsePositiveLimit(rawTimeout, '--timeout');
      } catch (err) {
        console.error(`✗ ${err.message}`);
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
    const isAll = subArgs.includes('--all');
    const isDryRun = subArgs.includes('--dry-run');
    const isYes = subArgs.includes('--yes') || subArgs.includes('-y');
    const isVacuumExplicit = subArgs.includes('--vacuum');
    const isNoVacuum = subArgs.includes('--no-vacuum');
    if (isVacuumExplicit && isNoVacuum) {
      throw new Error('"--vacuum" and "--no-vacuum" are mutually exclusive.');
    }
    const vacuumOption = isVacuumExplicit ? true : isNoVacuum ? false : undefined;

    const recentIdx = subArgs.indexOf('--recent');
    const keepIdx = subArgs.indexOf('--keep');
    const runIdIdx = subArgs.indexOf('--run-id');
    const runNameIdx = subArgs.indexOf('--run-name');

    const targetSelectors = [];
    if (isAll) targetSelectors.push('--all');
    if (recentIdx >= 0) targetSelectors.push('--recent');
    if (keepIdx >= 0) targetSelectors.push('--keep');
    if (runIdIdx >= 0) targetSelectors.push('--run-id');
    if (runNameIdx >= 0) targetSelectors.push('--run-name');
    if (targetSelectors.length > 1) {
      const formatted =
        targetSelectors.length === 2
          ? `"${targetSelectors[0]}" and "${targetSelectors[1]}"`
          : targetSelectors.map((s) => `"${s}"`).join(', ');
      throw new Error(`${formatted} are mutually exclusive.`);
    }

    let recent =
      recentIdx >= 0 ? parsePositiveLimit(subArgs[recentIdx + 1], '--recent') : undefined;
    let keep = keepIdx >= 0 ? parsePositiveLimit(subArgs[keepIdx + 1], '--keep') : undefined;
    let runId = runIdIdx >= 0 ? subArgs[runIdIdx + 1] : undefined;
    let runName = runNameIdx >= 0 ? subArgs[runNameIdx + 1] : undefined;
    let selectedRunIds = undefined;
    let selectedSrNumbers = undefined;
    const srMap = {};
    const runDetailMap = new Map();

    if (runId !== undefined && !runId.trim()) {
      throw new Error('Invalid value for --run-id: run ID cannot be empty.');
    }
    if (runName !== undefined && !runName.trim()) {
      throw new Error('Invalid value for --run-name: run name cannot be empty.');
    }

    const dbPath = resolve(cwd, historyDir, 'history.db');
    if (!existsSync(dbPath)) {
      throw new Error(
        `SQLite history database not found at "${historyDir}/history.db". Clean is supported for local SQLite engine only.`
      );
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
  if (TABLE_LIMIT_SUBS.has(sub) && isAllFlag && limitArgIdx >= 0) {
    throw new Error('"--all" and "--limit" are mutually exclusive.');
  }
  const explicitLimit =
    TABLE_LIMIT_SUBS.has(sub) && limitArgIdx >= 0
      ? parsePositiveLimit(subArgs[limitArgIdx + 1], '--limit')
      : undefined;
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
      cwd,
      outputDir: historyDir,
    });

    if (isExport) {
      const slug = opts.exportSlug || entityName.replace(/\s+/g, '-');
      const defaultFilename = generateExportFilename(slug);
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
  // SQLite and remote servers list projects identically.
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
    const allRows = projects.map((pr) => ({
      project_id: pr.projectId,
      project_name: pr.projectName,
      run_count: pr.runCount,
      last_run_at: pr.lastRunAt,
      last_run_status: pr.lastRunStatus,
    }));
    const rows =
      !isAllFlag && explicitLimit !== undefined ? allRows.slice(0, explicitLimit) : allRows;
    printTable({ columns, rows }, 'No projects found.', 'projects', {
      totalCount: allRows.length,
    });
    return;
  }

  const trendMetric =
    sub === 'trend' || sub === 'trends'
      ? extractPositionalArgs(subArgs.slice(1))[0] || 'passrate'
      : undefined;
  if (trendMetric !== undefined) {
    validateTrendMetric(trendMetric);
  }
  const slowLimit = sub === 'slow' ? resolveSlowLimit(subArgs) : undefined;

  // Remote runs query: served before the local SQLite store opens so remote-only setups (fresh
  // CI checkouts without a local history.db) can browse the server. When --remote is requested
  // but credentials are missing, or the request fails at the transport level (timeout, unreachable
  // host, or malformed response), warn and fall through to the local path; HTTP project-scope
  // rejections (400/403) are re-thrown.
  if (sub === 'runs' && subArgs.includes('--remote')) {
    const { remoteConfig, missing } = resolveRemoteBrowseOnce(subArgs, cwd, historyDir);
    if (remoteConfig) {
      const { RemoteHistoryStore, RemoteNetworkError } = await import('../../dist/index.js');
      const remoteStore = new RemoteHistoryStore({ ...remoteConfig, outputDir: historyDir });
      try {
        const { projectId, windowSize, executionEnvironment, testEnvironment } =
          parseHistoryQueryOptions(subArgs);
        const history = await remoteStore.getHistoryData({
          windowSize,
          filters: {
            projectId,
            executionEnvironment,
            testEnvironment,
          },
          sections: SECTION_FOR_SUB.runs,
        });
        const runsTable = buildRunsTable(history.runs || []);
        await handleDataset(runsTable, 'No historic test runs found.', 'runs', {
          all: isAllFlag,
          limit: explicitLimit,
          interactive: isInteractiveSession && !isExport,
        });
        return;
      } catch (err) {
        warnRemoteNetworkFallback(err, RemoteNetworkError, 'runs');
      } finally {
        await remoteStore.close();
      }
    } else {
      console.warn(remoteFallbackWarning(missing));
    }
    // Fall through to the local SQLite path.
  }

  // Remote analytics (flaky, regressions, slow, trends, files, tests): the remote server
  // computes these aggregates in /api/v1/history, so they render without a local history.db.
  // When --remote is requested but credentials are missing, or the server does not expose
  // /api/v1/history, warn and fall through to the local path instead of failing silently.
  if (subArgs.includes('--remote') && ANALYTICS_SUBS.includes(sub)) {
    const { remoteConfig, missing } = resolveRemoteBrowseOnce(subArgs, cwd, historyDir);
    if (remoteConfig) {
      const { RemoteHistoryStore, RemoteNetworkError } = await import('../../dist/index.js');
      const remoteStore = new RemoteHistoryStore({ ...remoteConfig, outputDir: historyDir });
      try {
        const { projectId, windowSize, executionEnvironment, testEnvironment } =
          parseHistoryQueryOptions(subArgs);
        const analytics = await remoteStore.getHistoryAnalytics(
          windowSize,
          {
            projectId,
            executionEnvironment,
            testEnvironment,
          },
          SECTION_FOR_SUB[sub]
        );
        if (analytics) {
          if (sub === 'tests' && analytics.tests === undefined) {
            console.warn(
              '⚠ Remote server did not include per-test history ("tests") in /api/v1/history — upgrade Zen Server for remote test history.'
            );
          }
          const filterRows =
            sub === 'files' ? analytics.files : sub === 'tests' ? analytics.tests : undefined;
          warnMissingRemoteFilterFields(sub, filterRows, subArgs);
          const remoteTable = buildAnalyticsTable(sub, analytics, subArgs, slowLimit, trendMetric);
          if (remoteTable) {
            const { emptyMessage, entityName, exportSlug } = analyticsDisplayMeta(sub, trendMetric);
            await handleDataset(remoteTable, emptyMessage, entityName, {
              all: isAllFlag,
              limit: sub === 'slow' ? slowLimit : explicitLimit,
              interactive: isInteractiveSession && !isExport,
              exportSlug,
            });
            return;
          }
        } else {
          console.warn(
            '⚠ Remote server does not expose /api/v1/history analytics — falling back to local history. Query local history.db instead, or upgrade the Zen Server.'
          );
        }
      } catch (err) {
        warnRemoteNetworkFallback(err, RemoteNetworkError, 'analytics');
      } finally {
        await remoteStore.close();
      }
    } else {
      console.warn(remoteFallbackWarning(missing));
    }
    // Fall through to the local SQLite analytics path.
  }

  // Maintenance commands operate on the local store directly and are handled before the
  // analytics path opens an auto-migrating store (which would pre-empt `migrate` by importing
  // legacy JSONL first) or holds a second connection during `vacuum`/`upload`.
  if (sub === 'vacuum') {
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
    return;
  }

  if (sub === 'migrate') {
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
    return;
  }

  if (sub === 'upload') {
    if (!process.stdin.isTTY) {
      throw new Error(
        'Interactive run selection requires a TTY. Run "zr history upload" in an interactive terminal.'
      );
    }
    const dbPath = resolve(cwd, historyDir, 'history.db');
    if (!existsSync(dbPath)) {
      console.log(`No local SQLite history database found at "${historyDir}/history.db".`);
      return;
    }

    /**
     * Reads the value that follows a CLI flag within the subcommand arguments.
     *
     * @param flag - The flag to look up (for example, `--server-url`).
     * @returns The token immediately after `flag`, or `undefined` when the flag is absent or trailing.
     */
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
        (existsSync(cachedConfigPath) ? JSON.parse(readFileSync(cachedConfigPath, 'utf-8')) : null);
      if (zenConfig?.history?.mode === 'remote') {
        configRemote = zenConfig.history;
      }
    } catch {
      /* ignore config read errors */
    }

    let serverUrl =
      getArgValue('--server-url') || process.env.ZEN_SERVER_URL || configRemote.serverUrl;
    let apiKey = getArgValue('--api-key') || process.env.ZEN_SERVER_API_KEY || configRemote.apiKey;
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
    return;
  }

  // Unknown subcommands print help instead of running the full analytics scan or tripping
  // the empty-workspace guard, and exit non-zero so removed/invalid commands fail in CI.
  if (sub !== 'runs' && !ANALYTICS_SUBS.includes(sub)) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  // Local analytics guard: error out on empty workspaces instead of creating a database.
  const historyDbPath = resolve(cwd, historyDir, 'history.db');
  let legacyRunFiles = [];
  try {
    legacyRunFiles = readdirSync(runsDirPath).filter((f) => f.endsWith('.jsonl'));
  } catch {
    /* runs dir missing */
  }
  if (legacyRunFiles.length === 0 && !existsSync(historyDbPath)) {
    throw new Error(`No historic runs found in "${historyDir}". Run your tests first.`);
  }
  checkDatabaseSizeWarning(historyDir, cwd);

  const { SqliteHistoryStore } = await import('../../dist/index.js');
  const store = new SqliteHistoryStore({ dbPath: historyDbPath, autoMigrate: true });

  try {
    const { projectId, windowSize, executionEnvironment, testEnvironment } =
      parseHistoryQueryOptions(subArgs);
    const scopeFilters = { projectId, executionEnvironment, testEnvironment };
    // Local analytics scan the full history when --window-size is omitted (sentinel window),
    // matching the historical unbounded-window behavior; section caps are lifted so the CLI
    // shows every flaky/slow row instead of the dashboard's 100/20-row defaults.
    const analyticsWindow = windowSize ?? UNBOUNDED_WINDOW;
    const historyData = await store.getHistoryData({
      windowSize: analyticsWindow,
      filters: scopeFilters,
      limits: {
        flaky: UNBOUNDED_WINDOW,
        slowest: slowLimit,
      },
      sections: SECTION_FOR_SUB[sub],
    });

    switch (sub) {
      case 'runs': {
        const runsTable = buildRunsTable(historyData.runs || []);
        await handleDataset(runsTable, 'No historic test runs found.', 'runs', {
          all: isAllFlag,
          limit: explicitLimit,
          interactive: isInteractiveSession && !isExport,
        });
        break;
      }

      case 'flaky': {
        const flakyTable = buildAnalyticsTable('flaky', historyData, subArgs);
        await handleDataset(flakyTable, 'No flaky tests found.', 'flaky tests', {
          all: isAllFlag,
          limit: explicitLimit,
          interactive: isInteractiveSession && !isExport,
        });
        break;
      }

      case 'regressions': {
        const regressionsTable = buildAnalyticsTable('regressions', historyData, subArgs);
        await handleDataset(regressionsTable, 'No test regressions found.', 'regressions', {
          all: isAllFlag,
          limit: explicitLimit,
          interactive: isInteractiveSession && !isExport,
        });
        break;
      }

      case 'slow': {
        const slowTable = buildAnalyticsTable('slow', historyData, subArgs, slowLimit);
        await handleDataset(slowTable, 'No slow tests found.', 'slow tests', {
          all: isAllFlag,
          limit: slowLimit,
          interactive: isInteractiveSession && !isExport,
        });
        break;
      }

      case 'trend':
      case 'trends': {
        const trendTable = buildAnalyticsTable(sub, historyData, subArgs, undefined, trendMetric);
        const { emptyMessage, entityName, exportSlug } = analyticsDisplayMeta(sub, trendMetric);
        await handleDataset(trendTable, emptyMessage, entityName, {
          all: isAllFlag,
          limit: explicitLimit,
          interactive: isInteractiveSession && !isExport,
          exportSlug,
        });
        break;
      }

      case 'files': {
        const filesTable = buildAnalyticsTable('files', historyData, subArgs);
        await handleDataset(filesTable, 'No spec files history found.', 'spec files', {
          all: isAllFlag,
          limit: explicitLimit,
          interactive: isInteractiveSession && !isExport,
        });
        break;
      }

      case 'tests': {
        const testsTable = buildAnalyticsTable('tests', historyData, subArgs);
        await handleDataset(testsTable, 'No test history found.', 'tests', {
          all: isAllFlag,
          limit: explicitLimit,
          interactive: isInteractiveSession && !isExport,
        });
        break;
      }
    }
  } finally {
    await store.close();
  }
}
