/**
 * Public surface of `@zen-reports/zen-runtime`.
 *
 * This barrel is deliberately curated: it exposes the runner-agnostic Node capabilities shared by
 * the CLI, the Playwright/Vitest reporters, and the UI dashboard, while keeping SQLite internals
 * (`history/sqlite/*` decomposition modules) and raw schema SQL private to the package.
 */

// --- Configuration resolution -------------------------------------------------------------
export { countLegacyJsonlRuns } from './config/legacyRuns.js';
export { deriveProjectName } from './config/projectName.js';
export { loadZenConfig } from './config/loadZenConfig.js';
export { resolveConfig } from './config/resolveConfig.js';
export { resolveCoverageOptions } from './config/coverageOptions.js';
export { resolveExecutorInfo } from './config/executor.js';
export { resolveRunNumber } from './config/runNumber.js';
export type { ReporterConfig } from './config/types.js';

// --- Run history stores -------------------------------------------------------------------
export {
  RemoteHistoryStore,
  RemoteHistoryError,
  RemoteNetworkError,
} from './history/RemoteHistoryStore.js';
export type {
  RemoteHistoryStoreOptions,
  RemoteNetworkErrorKind,
} from './history/RemoteHistoryStore.js';
export { SqliteHistoryStore } from './history/sqlite/SqliteHistoryStore.js';
export type {
  CleanHistoryOptions,
  CleanHistoryResult,
  ConflictingRunDetail,
  SqliteHistoryStoreOptions,
} from './history/sqlite/types.js';
export type { HistoryStore } from './history/HistoryStore.js';
export { migrateJsonlToSqlite } from './history/migration.js';
export type { MigrationOptions, MigrationResult } from './history/migration.js';
export { aggregateAttachmentNotices } from './history/attachmentNotices.js';
export { readCoverageReportFile, resolvePostRunCoveragePayload } from './history/coverageFile.js';
export { uploadLocalRunsToRemote } from './history/upload.js';
export type { UploadLocalRunsOptions, UploadLocalRunsResult } from './history/upload.js';

// --- Run history records ------------------------------------------------------------------
export { buildRunId, deriveProjectId, normalizeRunner, slugify } from './runHistory.js';
export { PENDING_RUNS_DIRNAME, resolveHistoryDbPath, writeRunHistory } from './runHistoryWriter.js';
export type { ShardConfig, WriteRunHistoryOptions } from './runHistoryWriter.js';

// --- Attachments --------------------------------------------------------------------------
export { processAttachments, resolveAttachmentExtension } from './attachmentManager.js';
export type { RawAttachment } from './attachmentManager.js';

// --- HTML report helpers ------------------------------------------------------------------
export {
  pruneReportDataForSummary,
  pruneSuiteForSummary,
  updateReportHtmlFiles,
} from './htmlUtils.js';

// --- Report launching ---------------------------------------------------------------------
export { findBinPath, getShowReportCommand, maybeOpenReport } from './reportLauncher.js';

// --- Environment & toolchain detection ----------------------------------------------------
export { detectPackageManager } from './packageManager.js';
export { getGitBranch, getGitCommit } from './gitUtils.js';
export {
  getExecutionEnvironment,
  getOsName,
  getPlaywrightVersion,
  getReportOutputDir,
  getVitestVersion,
  getZenReporterVersion,
} from './system.js';
