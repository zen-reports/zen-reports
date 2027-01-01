/**
 * Public surface of `@zen-reports/zen-cli`.
 *
 * The CLI is a thin interactive layer: the terminal menu and command dispatch live in `bin/`,
 * while all runner-agnostic logic (config resolution, history persistence, report launching)
 * lives in `@zen-reports/zen-runtime`. This barrel re-exports only the runtime symbols the
 * `bin/` commands consume, so `bin/*.js` keeps importing from `../../dist/index.js`.
 *
 * Reporters and the UI dashboard import `@zen-reports/zen-runtime` directly rather than going
 * through the CLI.
 */
export {
  RemoteHistoryStore,
  RemoteNetworkError,
  SqliteHistoryStore,
  loadZenConfig,
  migrateJsonlToSqlite,
  readCoverageReportFile,
  resolveCoverageOptions,
  resolveHistoryDbPath,
  resolvePostRunCoveragePayload,
  updateReportHtmlFiles,
  uploadLocalRunsToRemote,
} from '@zen-reports/zen-runtime';
export { generateCoverageReports, mergeCoverageReports } from '@zen-reports/zen-coverage';
export { collectNodeV8Coverage, runNodeTestsWithCoverage } from '@zen-reports/zen-coverage/node';
export {
  getOsName,
  getPlaywrightVersion,
  getReportOutputDir,
  getVitestVersion,
  getZenReporterVersion,
} from '@zen-reports/zen-runtime';
