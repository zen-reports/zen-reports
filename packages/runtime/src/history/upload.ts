import type { RemoteHistoryConfig, TestCase } from '@zen-reports/zen-core';
import { normalizeRunner } from '../runHistory.js';
import { RemoteHistoryError, RemoteHistoryStore } from './RemoteHistoryStore.js';
import { SqliteHistoryStore } from './sqlite/SqliteHistoryStore.js';

export interface UploadLocalRunsOptions {
  dbPath: string;
  outputDir: string;
  remoteConfig: RemoteHistoryConfig;
  runIds: string[];
  deleteAfterUpload?: boolean;
}

export interface UploadLocalRunsResult {
  uploadedRunIds: string[];
  failedRuns: Array<{ runId: string; error: string }>;
}

/**
 * Uploads selected local SQLite runs to a configured remote history server.
 * Processes runs in chronological order so server-side `{N}` numbering
 * increments naturally.
 * The local store is opened with `autoMigrate: false`, so adjacent legacy
 * `runs/*.jsonl` files are never imported during an upload.
 *
 * @param options - Upload configuration including database path, remote config, and run IDs.
 * @returns {Promise<UploadLocalRunsResult>} Summary of uploaded and failed run IDs.
 */
export async function uploadLocalRunsToRemote(
  options: UploadLocalRunsOptions
): Promise<UploadLocalRunsResult> {
  // Upload reads existing runs only; auto-migrating here would silently mutate
  // the database mid-upload (see docs/history-migration.md).
  const sqliteStore = new SqliteHistoryStore({ dbPath: options.dbPath, autoMigrate: false });
  const remoteStore = new RemoteHistoryStore({
    ...options.remoteConfig,
    outputDir: options.outputDir,
  });

  const uploadedRunIds: string[] = [];
  const failedRuns: Array<{ runId: string; error: string }> = [];

  try {
    await sqliteStore.init();
    await remoteStore.init();

    // Sort selected runs chronologically so {N} increments in order
    const allRuns = await sqliteStore.listRuns();
    const runOrderMap = new Map(allRuns.map((r) => [r.run_id, r.started_at]));
    const sortedRunIds = [...options.runIds].sort((a, b) => {
      const timeA = runOrderMap.get(a) ?? '';
      const timeB = runOrderMap.get(b) ?? '';
      return timeA.localeCompare(timeB);
    });

    for (const runId of sortedRunIds) {
      try {
        const report = await sqliteStore.getRunReport(runId);
        if (!report) {
          failedRuns.push({ runId, error: 'Run not found in local SQLite database.' });
          continue;
        }

        const { testRun } = report;
        const testCases: TestCase[] = [];
        for (const suite of testRun.suites) {
          if (Array.isArray(suite.cases)) {
            testCases.push(...suite.cases);
          }
        }

        const inferredRunner = normalizeRunner(testRun.runner, testRun.summary);
        const rawSystemNotices = await sqliteStore.getRawSystemNotices(runId);

        const remoteRunId = await remoteStore.saveRun({
          startTime: testRun.summary.startTime,
          testRunName: testRun.testRunName || runId,
          rawTestRunName: testRun.rawTestRunName,
          testEnvironment: testRun.summary.testEnvironment,
          executorName: testRun.executorName,
          executorEmail: testRun.executorEmail,
          projectName: testRun.projectName || 'Zen Reports',
          outputDir: options.outputDir,
          runner: inferredRunner,
          summary: testRun.summary,
          endedAt: testRun.summary.endTime,
          testCases,
          configWarnings: testRun.configWarnings,
          systemNotices: rawSystemNotices,
        });

        const localCoverage = await sqliteStore.getRunCoverage(runId, { includeLines: true });
        if (localCoverage) {
          try {
            await remoteStore.saveCoverage(remoteRunId, {
              schemaVersion: 1,
              runner: localCoverage.runner ?? undefined,
              generatedAt: localCoverage.generatedAt,
              summary: localCoverage.summary,
              thresholds: localCoverage.thresholds ?? null,
              thresholdPassed: localCoverage.thresholdPassed ?? null,
              files: localCoverage.files,
            });
          } catch (covErr) {
            if (!(covErr instanceof RemoteHistoryError && covErr.status === 404)) {
              throw covErr;
            }
          }
        }

        uploadedRunIds.push(runId);

        if (options.deleteAfterUpload) {
          await sqliteStore.cleanHistory({ runId });
        }
      } catch (err) {
        failedRuns.push({
          runId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } finally {
    await remoteStore.close();
    await sqliteStore.close();
  }

  return { uploadedRunIds, failedRuns };
}
