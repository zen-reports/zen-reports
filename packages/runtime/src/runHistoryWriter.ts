import * as fs from 'fs';
import * as path from 'path';
import { SqliteHistoryStore } from './history/sqlite/SqliteHistoryStore.js';
import { RemoteHistoryStore } from './history/RemoteHistoryStore.js';
import { aggregateAttachmentNotices } from './history/attachmentNotices.js';
import { buildRunId, deriveProjectId } from './runHistory.js';
import { formatZenMessage } from '@zen-reports/zen-core';
import type {
  AttachmentNotice,
  CoverageReportPayload,
  HistoryConfig,
  ResultSummary,
  TestCase,
} from '@zen-reports/zen-core';

export interface ShardConfig {
  current: number;
  total: number;
}

export interface WriteRunHistoryOptions {
  startTime: string;
  testRunName: string;
  /**
   * Original user-supplied test run name template (e.g. "Unit Tests Run #{N}"),
   * before `{N}` is replaced with the actual run number. Persisted so
   * historical run reconstruction can restore the configured template.
   */
  rawTestRunName?: string;
  executorName?: string;
  executorEmail?: string;
  projectId?: string;
  /** True when `projectId` was derived from `projectName` rather than explicitly configured. */
  isDerivedProjectId?: boolean;
  projectName: string;
  /** Execution environment where the run was executed ('ci' or 'local'). */
  executionEnvironment?: string;
  /** Target environment label for the run; `'Not configured'` when unset. */
  testEnvironment?: string;
  shard?: ShardConfig | null;
  outputDir: string;
  /** The test runner that generated this report ('playwright' or 'vitest'). */
  runner?: 'playwright' | 'vitest';
  summary: ResultSummary;
  endedAt: string;
  testCases: TestCase[];
  stepCategories?: Record<string, number>;
  historyConfig?: HistoryConfig;
  maxRuns?: number;
  windowSize?: number;
  configWarnings?: string[];
  systemNotices?: string[];
  /** Structured per-attachment upload notices to persist in SQLite and pending-run sidecars. */
  attachmentNotices?: AttachmentNotice[];
  /** Optional canonical coverage payload to persist/upload after `saveRun` completes. */
  coverage?: CoverageReportPayload;
  onResolvedTestRunName?: (resolvedName: string) => void;
}

/** Directory name (relative to the report output directory) for pending run sidecars. */
export const PENDING_RUNS_DIRNAME = 'pending-runs';

const MAX_SAVE_ATTEMPTS = 3;

/**
 * Prints a yellow "[Zen Reports Warning]" line to stderr, colored only when
 * stderr is a TTY. Use for degraded-but-recoverable history situations, such as
 * a remote ingestion fallback that preserved the run in local storage.
 *
 * @param message - Warning description to print.
 * @param rest - Additional values forwarded to console.warn (e.g. the error object).
 * @returns {void}
 */
function printZenWarning(message: string, ...rest: unknown[]): void {
  console.warn(formatZenMessage('warning', message), ...rest);
}

/**
 * Prints a red "[Zen Reports Error]" line to stderr, colored only when stderr
 * is a TTY. Use for history persistence failures where the run was not saved.
 *
 * @param message - Error description to print.
 * @param rest - Additional values forwarded to console.error (e.g. the error object).
 * @returns {void}
 */
function printZenError(message: string, ...rest: unknown[]): void {
  console.error(formatZenMessage('error', message), ...rest);
}

/**
 * Persists a run payload to the pending-runs sidecar directory so it can be
 * re-hydrated into the history database on a later successful write.
 *
 * @param outputDir - Absolute report output directory.
 * @param options - Full run payload for the failed write.
 * @returns {void}
 */
function persistPendingRun(outputDir: string, options: WriteRunHistoryOptions): void {
  try {
    const runId = buildRunId(options.startTime, options.testRunName, options.shard ?? null);
    const pendingDir = path.join(outputDir, PENDING_RUNS_DIRNAME);
    fs.mkdirSync(pendingDir, { recursive: true });
    let fileName = `${runId}.json`;
    let suffix = 2;
    while (fs.existsSync(path.join(pendingDir, fileName))) {
      fileName = `${runId}-${suffix}.json`;
      suffix += 1;
    }
    fs.writeFileSync(path.join(pendingDir, fileName), JSON.stringify(options, null, 2));
  } catch {
    /* Sidecar persistence is best-effort; never break report generation */
  }
}

interface SaveResult {
  ok: boolean;
  error?: unknown;
}

/**
 * Determines whether a history write must skip legacy JSONL auto-migration.
 * Remote-mode runs — including their local fallback writes — persist only the
 * current run; importing adjacent `runs/*.jsonl` files stays an explicit
 * `zr history migrate` operation (see docs/history-migration.md).
 *
 * @param historyConfig - History configuration carried by the run payload, if any.
 * @returns {boolean} True when legacy JSONL auto-migration must be disabled for this write.
 */
function shouldSkipJsonlAutoMigrate(historyConfig?: HistoryConfig): boolean {
  return (
    typeof historyConfig === 'object' && historyConfig !== null && historyConfig.mode === 'remote'
  );
}

/**
 * Saves a run to the local SQLite history store, retrying on transient database
 * locks with linear backoff.
 * Remote-mode payloads open the store with `autoMigrate: false`, so a fallback
 * write never imports adjacent legacy `runs/*.jsonl` files.
 *
 * @param dbPath - Absolute history database path.
 * @param options - Run payload to persist.
 * @param maxRuns - Maximum number of runs to keep in the store.
 * @param windowSize - History window size.
 * @returns {Promise<SaveResult>} Success flag plus the final error when all attempts failed.
 */
async function saveRunWithRetry(
  dbPath: string,
  options: WriteRunHistoryOptions,
  maxRuns?: number,
  windowSize?: number
): Promise<SaveResult> {
  let lastError: unknown;
  let savedRunId: string | undefined;
  for (let attempt = 1; attempt <= MAX_SAVE_ATTEMPTS; attempt++) {
    try {
      const store = new SqliteHistoryStore({
        dbPath,
        maxRuns,
        windowSize,
        autoMigrate: !shouldSkipJsonlAutoMigrate(options.historyConfig),
      });
      try {
        if (!savedRunId) {
          savedRunId = await store.saveRun(options);
        }
        if (options.coverage) {
          await store.saveCoverage(savedRunId, options.coverage);
        }
        return { ok: true };
      } finally {
        await store.close();
      }
    } catch (error) {
      lastError = error;
      if (attempt < MAX_SAVE_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
  }
  return { ok: false, error: lastError };
}

interface RehydratedRun {
  /** Final run ID assigned by the history store. */
  runId: string;
  /** Run name of the re-hydrated run. */
  testRunName: string;
}

/**
 * Re-hydrates pending sidecar run payloads into the history database and
 * removes each file after a successful save.
 * Remote-mode pending payloads likewise open the store with `autoMigrate: false`.
 *
 * @param dbPath - Absolute history database path.
 * @param outputDir - Absolute report output directory.
 * @param maxRuns - Maximum number of runs to keep in the store.
 * @param windowSize - History window size.
 * @returns {Promise<RehydratedRun[]>} Runs that were re-hydrated, with their final run IDs.
 */
async function rehydratePendingRuns(
  dbPath: string,
  outputDir: string,
  maxRuns?: number,
  windowSize?: number
): Promise<RehydratedRun[]> {
  const pendingDir = path.join(outputDir, PENDING_RUNS_DIRNAME);
  if (!fs.existsSync(pendingDir)) {
    return [];
  }

  let files: string[];
  try {
    files = fs
      .readdirSync(pendingDir)
      .filter((f) => f.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }

  const rehydrated: RehydratedRun[] = [];
  for (const file of files) {
    try {
      const pending = JSON.parse(
        fs.readFileSync(path.join(pendingDir, file), 'utf8')
      ) as WriteRunHistoryOptions;
      const store = new SqliteHistoryStore({
        dbPath,
        maxRuns,
        windowSize,
        autoMigrate: !shouldSkipJsonlAutoMigrate(pending.historyConfig),
      });
      let runId: string;
      try {
        runId = await store.saveRun(withResolvedProjectId(pending));
        if (pending.coverage) {
          await store.saveCoverage(runId, pending.coverage);
        }
      } finally {
        await store.close();
      }
      fs.rmSync(path.join(pendingDir, file), { force: true });
      rehydrated.push({ runId, testRunName: pending.testRunName });
      console.log(
        `\n\x1b[36mℹ\x1b[0m Zen Reports: Rehydrated pending run "${pending.testRunName}" into execution history.`
      );
    } catch (error) {
      printZenWarning(`Failed to rehydrate pending run ${file}:`, error);
    }
  }
  return rehydrated;
}

/**
 * Writes a run to the local SQLite history store. On failure, preserves the
 * run in the pending-runs sidecar and appends a system notice; on success,
 * re-hydrates any previously pending runs and appends a system notice for
 * each re-hydrated run (name + run ID) so the recovery is tracked in the
 * next run's history record.
 *
 * @param dbPath - Absolute history database path.
 * @param outputDir - Absolute report output directory.
 * @param options - Run payload and notices to persist.
 * @param maxRuns - Maximum number of runs to keep in the store.
 * @param windowSize - History window size.
 * @returns Updated system notices when failure or re-hydration notices were
 * added, otherwise undefined.
 */
async function writeLocalHistory(
  dbPath: string,
  outputDir: string,
  options: WriteRunHistoryOptions,
  maxRuns?: number,
  windowSize?: number
): Promise<string[] | undefined> {
  const saveResult = await saveRunWithRetry(dbPath, options, maxRuns, windowSize);
  if (!saveResult.ok) {
    persistPendingRun(outputDir, options);
    const reason =
      saveResult.error instanceof Error ? saveResult.error.message : String(saveResult.error);
    printZenError(
      `History write failed after ${MAX_SAVE_ATTEMPTS} attempts; run preserved in pending-runs sidecar: ${reason}`
    );
    const notice = `error:History write failed (${reason}). This run was not saved to execution history yet; it is preserved in the pending-runs sidecar and will be re-added on the next successful history write.`;
    return options.systemNotices ? [...options.systemNotices, notice] : [notice];
  }
  const rehydrated = await rehydratePendingRuns(dbPath, outputDir, maxRuns, windowSize);
  if (rehydrated.length === 0) {
    return undefined;
  }
  const rehydrationNotices = rehydrated.map(
    (run) =>
      `Rehydrated pending run "${run.testRunName}" (run ID: ${run.runId}) into execution history.`
  );
  return options.systemNotices
    ? [...options.systemNotices, ...rehydrationNotices]
    : rehydrationNotices;
}

/**
 * Prints aggregated attachment upload notices using the appropriate severity channel.
 *
 * @param aggregatedNotices - Severity-prefixed notice strings from `aggregateAttachmentNotices`.
 * @returns {void}
 */
function printAggregatedAttachmentNotices(aggregatedNotices: string[]): void {
  for (const notice of aggregatedNotices) {
    if (notice.startsWith('error:')) {
      printZenError(notice.replace(/^error:\s*/i, ''));
    } else if (notice.startsWith('warning:')) {
      printZenWarning(notice.replace(/^warning:\s*/i, ''));
    } else {
      printZenWarning(notice);
    }
  }
}

/**
 * Resolves the stable project identifier that groups history runs.
 *
 * Local runs otherwise fall back to the project name, so renaming the repository or package
 * would split one project's history across two entries in the dashboard filter. An explicit id
 * survives a rename, and the CI environment variable keeps it stable across checkouts.
 *
 * @param options - Write options carrying the history configuration and any explicit id.
 * @returns The options with `projectId` resolved, unchanged when an id is already set.
 */
function withResolvedProjectId(options: WriteRunHistoryOptions): WriteRunHistoryOptions {
  const explicitId = options.projectId?.trim();
  if (explicitId) return { ...options, projectId: explicitId };
  const history = options.historyConfig;
  const configuredId =
    typeof history === 'object' && history !== null && 'projectId' in history
      ? history.projectId?.trim()
      : undefined;
  const envId = process.env.ZEN_PROJECT_ID?.trim();
  if (configuredId || envId) {
    return {
      ...options,
      projectId: configuredId || envId,
      isDerivedProjectId: false,
    };
  }
  return {
    ...options,
    projectId: deriveProjectId(options.projectName),
    isDerivedProjectId: true,
  };
}

/**
 * Writes the execution history for a completed test run to SQLite (local or remote).
 * Failure policy: catch-and-log only — history writing must never break report/HTML
 * generation. If the local write ultimately fails, the run is preserved in the
 * pending-runs sidecar and a system notice is added to the report.
 * Remote-mode fallback writes persist only the current run; adjacent legacy
 * `runs/*.jsonl` files are never auto-imported (use `zr history migrate`).
 *
 * @param incoming - Execution results and summary details.
 * @returns Array of system notice strings if any were added during the write (e.g.,
 * fallback to local or failed persistence), otherwise undefined.
 */
export async function writeRunHistory(
  incoming: WriteRunHistoryOptions
): Promise<string[] | undefined> {
  const options = withResolvedProjectId(incoming);
  const cwd = process.cwd();
  const normalizedCwd = cwd.endsWith('/') ? cwd.slice(0, -1) : cwd;
  const outputDir = path.resolve(normalizedCwd, options.outputDir);

  try {
    if (
      typeof options.historyConfig === 'object' &&
      options.historyConfig !== null &&
      options.historyConfig.mode === 'remote'
    ) {
      const fallbackToLocal = options.historyConfig.fallbackToLocal !== false;
      let remoteStore: RemoteHistoryStore | undefined;
      try {
        remoteStore = new RemoteHistoryStore({
          ...options.historyConfig,
          outputDir: options.outputDir,
        });
        const remoteRunId = await remoteStore.saveRun(options);
        const resolvedName = remoteStore.getLastSavedRunName();
        if (resolvedName && options.onResolvedTestRunName) {
          options.onResolvedTestRunName(resolvedName);
        }
        const coverageNotices: string[] = [];
        if (options.coverage) {
          try {
            await remoteStore.saveCoverage(remoteRunId, options.coverage);
          } catch (covErr) {
            const msg = covErr instanceof Error ? covErr.message : String(covErr);
            printZenWarning(
              'Remote coverage upload failed; test run was saved without coverage.',
              msg
            );
            coverageNotices.push(
              `warning:Remote coverage upload failed (${msg}). Test run was saved without coverage.`
            );
          }
        }
        const attachmentNotices = remoteStore.getLastSavedAttachmentNotices();
        const aggregatedAttachmentNotices = aggregateAttachmentNotices(attachmentNotices);
        if (aggregatedAttachmentNotices.length > 0) {
          printAggregatedAttachmentNotices(aggregatedAttachmentNotices);
        }
        const combinedNotices = [...aggregatedAttachmentNotices, ...coverageNotices];
        if (combinedNotices.length > 0) {
          return options.systemNotices
            ? [...options.systemNotices, ...combinedNotices]
            : combinedNotices;
        }
        return options.systemNotices;
      } catch (remoteError) {
        const salvagedAttachmentNotices = remoteStore?.getLastSavedAttachmentNotices() ?? [];
        const aggregatedAttachmentNotices = aggregateAttachmentNotices(salvagedAttachmentNotices);
        if (aggregatedAttachmentNotices.length > 0) {
          printAggregatedAttachmentNotices(aggregatedAttachmentNotices);
        }

        if (!fallbackToLocal) {
          const message = remoteError instanceof Error ? remoteError.message : String(remoteError);
          console.error(
            `[zen-reports] Remote history upload failed (fallbackToLocal is false): ${message}`
          );
          process.exitCode = 1;
          return;
        }

        printZenWarning(
          'Remote history ingestion failed; falling back to local SQLite store.',
          remoteError instanceof Error ? remoteError.message : String(remoteError)
        );

        const notice =
          'warning:Remote history ingestion server unreachable or rejected upload. Execution history was preserved in local SQLite storage.';
        const rawSystemNotices = options.systemNotices
          ? [...options.systemNotices, notice]
          : [notice];
        const mergedSystemNotices = [...rawSystemNotices, ...aggregatedAttachmentNotices];

        const dbPath = resolveHistoryDbPath(normalizedCwd, outputDir, options.historyConfig);
        const result = await writeLocalHistory(
          dbPath,
          outputDir,
          {
            ...options,
            systemNotices: rawSystemNotices,
            attachmentNotices:
              salvagedAttachmentNotices.length > 0 ? salvagedAttachmentNotices : undefined,
          },
          options.maxRuns,
          options.windowSize
        );
        if (!result) {
          return mergedSystemNotices;
        }
        return aggregatedAttachmentNotices.length > 0
          ? [...result, ...aggregatedAttachmentNotices]
          : result;
      } finally {
        if (remoteStore) {
          await remoteStore.close();
        }
      }
    }

    const dbPath = resolveHistoryDbPath(normalizedCwd, outputDir, options.historyConfig);
    const result = await writeLocalHistory(
      dbPath,
      outputDir,
      options,
      options.maxRuns,
      options.windowSize
    );
    return result ?? options.systemNotices;
  } catch (e) {
    printZenError('History write failed.', e);
    return options.systemNotices;
  }
}

/**
 * Resolves the absolute path to the SQLite history database.
 *
 * @param cwd - Current working directory.
 * @param outputDir - Absolute report output directory.
 * @param history - User history configuration, if any.
 * @returns Absolute path to the history database file.
 */
export function resolveHistoryDbPath(
  cwd: string,
  outputDir: string,
  history?: HistoryConfig
): string {
  if (typeof history === 'object' && history !== null) {
    if ('dbFilename' in history && history.dbFilename) {
      return path.join(outputDir, path.basename(String(history.dbFilename)));
    }
    if ('dbPath' in history && history.dbPath) {
      return path.resolve(cwd, String(history.dbPath));
    }
  }
  return path.join(outputDir, 'history.db');
}
