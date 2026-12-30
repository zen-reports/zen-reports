import { getExecutionEnvironment } from '../../system.js';
import { DEFAULT_TEST_ENVIRONMENT } from '@zen-reports/zen-core';
import type { TestCase as TestCaseModel } from '@zen-reports/zen-core';
import type { WriteRunHistoryOptions } from '../../runHistoryWriter.js';
import type { SqliteDatabase, SqliteStatement } from './types.js';

/**
 * Returns the persisted derived `project_id` from `history_meta` if one exists,
 * otherwise persists `candidateId` and returns it so subsequent renames do not drift.
 *
 * @param db - Open SQLite database connection.
 * @param candidateId - The newly derived project identifier.
 * @returns The canonical derived project identifier for this database.
 */
export function getOrPersistDerivedProjectId(db: SqliteDatabase, candidateId: string): string {
  const existing = db.prepare("SELECT value FROM history_meta WHERE key = 'project_id'").get() as
    { value: string } | undefined;
  if (existing?.value) {
    return existing.value;
  }
  db.prepare("INSERT OR IGNORE INTO history_meta (key, value) VALUES ('project_id', ?)").run(
    candidateId
  );
  return candidateId;
}

/**
 * Resolves a run ID that does not collide with an existing run in the database.
 *
 * Appends a monotonically increasing `-N` suffix (starting at 2) until the candidate is unique,
 * so two runs started in the same millisecond with the same name still get distinct IDs.
 *
 * @param db - Open SQLite database connection.
 * @param baseRunId - Preferred run ID derived from start time, run name, and shard.
 * @returns A run ID guaranteed not to exist in `history_runs`.
 */
export function resolveUniqueRunId(db: SqliteDatabase, baseRunId: string): string {
  let finalRunId = baseRunId;
  let suffix = 2;

  const checkStmt = db.prepare('SELECT 1 FROM history_runs WHERE run_id = ?');

  while (checkStmt.get(finalRunId)) {
    finalRunId = `${baseRunId}-${suffix}`;
    suffix += 1;
  }

  return finalRunId;
}

/**
 * Inserts a single run summary row into `history_runs`.
 *
 * @param db - Open SQLite database connection.
 * @param options - Execution results and summary details for the completed run.
 * @param resolvedProjectId - Canonical project identifier to store on the run.
 * @param finalRunId - Unique run ID resolved for this execution.
 * @returns {void}
 */
export function insertRun(
  db: SqliteDatabase,
  options: WriteRunHistoryOptions,
  resolvedProjectId: string,
  finalRunId: string
): void {
  const summary = options.summary;
  const stepCategories = options.stepCategories;

  const insertRunStmt = db.prepare(`
    INSERT INTO history_runs (
      run_id, run_name, raw_test_run_name, executor_name, executor_email, project_id, project_name, started_at, ended_at,
      run_duration_ms, run_sequential_duration_ms, run_total,
      run_passed, run_flaky, run_failed, run_skipped, run_timed_out, run_interrupted,
      run_workers, run_projects, step_assertions, step_actions,
      step_network, step_hooks, step_waits, step_others,
      git_branch, git_commit, git_commit_full,
      runner_version, runner, os_name, execution_environment, test_environment,
      config_warnings, system_notices, attachment_notices
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?
    )
  `);

  insertRunStmt.run(
    finalRunId,
    options.testRunName,
    options.rawTestRunName ?? null,
    options.executorName ?? null,
    options.executorEmail ?? null,
    resolvedProjectId,
    options.projectName,
    summary.startTime,
    options.endedAt,
    summary.duration ?? 0,
    summary.totalSequentialDuration ?? null,
    summary.total,
    summary.passed,
    summary.flaky ?? 0,
    summary.failed,
    summary.skipped,
    summary.timedOut,
    summary.interrupted ?? 0,
    summary.workers ?? null,
    summary.numberOfProjects,
    stepCategories?.assertions ?? 0,
    stepCategories?.actions ?? 0,
    stepCategories?.network ?? 0,
    stepCategories?.hooks ?? 0,
    stepCategories?.waits ?? 0,
    stepCategories?.others ?? 0,
    summary.gitBranch ?? null,
    summary.gitCommit ?? null,
    summary.gitCommitFull ?? null,
    summary.playwrightVersion ?? summary.vitestVersion ?? null,
    options.runner ?? null,
    summary.osName ?? null,
    options.executionEnvironment ?? getExecutionEnvironment(),
    options.testEnvironment ?? process.env.ZEN_REPORT_ENV?.trim() ?? DEFAULT_TEST_ENVIRONMENT,
    options.configWarnings ? JSON.stringify(options.configWarnings) : null,
    options.systemNotices ? JSON.stringify(options.systemNotices) : null,
    options.attachmentNotices && options.attachmentNotices.length > 0
      ? JSON.stringify(options.attachmentNotices)
      : null
  );
}

/**
 * Inserts one test case execution row into `history_test_cases`.
 *
 * @param stmt - Prepared `history_test_cases` insert statement.
 * @param runId - Run ID the execution belongs to.
 * @param tc - Normalized test case model from the test runner.
 * @returns {void}
 */
export function insertTestCase(stmt: SqliteStatement, runId: string, tc: TestCaseModel): void {
  const suite = (tc.describePath?.length ? tc.describePath.join(' > ') : tc.parent) || '';
  const attempts = tc.attempts ?? 1;
  const failedAttempts = tc.failedAttempts?.length ?? 0;
  const passedOnRetry = attempts > 1 && tc.status === 'passed' ? 1 : 0;
  const errorMessage = tc.errors?.[0]?.message ?? null;
  const errorStack = tc.errors?.[0]?.stack ?? null;
  const errorFile = tc.errors?.[0]?.location?.file ?? null;
  const errorLine = tc.errors?.[0]?.location?.line ?? null;
  const tagsJson = tc.tags && tc.tags.length > 0 ? JSON.stringify(tc.tags) : null;
  const stepsJson = tc.steps && tc.steps.length > 0 ? JSON.stringify(tc.steps) : null;
  const failedAttemptsJson =
    tc.failedAttempts && tc.failedAttempts.length > 0 ? JSON.stringify(tc.failedAttempts) : null;
  const stdoutJson = tc.stdout && tc.stdout.length > 0 ? JSON.stringify(tc.stdout) : null;
  const stderrJson = tc.stderr && tc.stderr.length > 0 ? JSON.stringify(tc.stderr) : null;

  const project = typeof tc.project === 'string' ? tc.project.trim() || null : null;

  stmt.run(
    runId,
    tc.fileName,
    suite,
    tc.title,
    project,
    tc.status,
    Math.round(tc.duration),
    attempts,
    failedAttempts,
    passedOnRetry,
    errorMessage,
    errorStack,
    errorFile,
    errorLine,
    tagsJson,
    stepsJson,
    failedAttemptsJson,
    stdoutJson,
    stderrJson
  );
}

/**
 * Inserts every attachment (including retry attachments) for one test case into `history_attachments`.
 *
 * Attachments are de-duplicated within the test case by path/name/content-type key, and inline
 * body text is truncated to 64KB to keep the database bounded.
 *
 * @param stmt - Prepared `history_attachments` insert statement.
 * @param runId - Run ID the attachments belong to.
 * @param tc - Normalized test case model carrying attachments and failed attempts.
 * @returns {void}
 */
export function insertAttachments(stmt: SqliteStatement, runId: string, tc: TestCaseModel): void {
  const allAttachments: {
    name: string;
    contentType?: string;
    path?: string | null;
    body?: string | null;
  }[] = [];

  if (tc.attachments && tc.attachments.length > 0) {
    allAttachments.push(...tc.attachments);
  }

  if (tc.failedAttempts && tc.failedAttempts.length > 0) {
    for (const fa of tc.failedAttempts) {
      if (fa.attachments && fa.attachments.length > 0) {
        allAttachments.push(...fa.attachments);
      }
    }
  }

  // De-duplicate attachments in the same test case by file path or name
  const seen = new Set<string>();
  for (const att of allAttachments) {
    const key = `${att.path || ''}|${att.name}|${att.contentType || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const filePath = att.path || '';
    // Body text snippet: store truncated string up to 64KB if available
    let bodyText: string | null = null;
    if (att.body) {
      bodyText = att.body.length > 65536 ? att.body.slice(0, 65536) : att.body;
    }

    const project = typeof tc.project === 'string' ? tc.project.trim() || null : null;

    stmt.run(
      runId,
      tc.fileName,
      tc.title,
      tc.status,
      project,
      att.name || 'attachment',
      att.contentType || null,
      filePath,
      bodyText
    );
  }
}

/**
 * Inserts all test case executions and their attachments for a completed run.
 *
 * @param db - Open SQLite database connection.
 * @param runId - Unique run ID the executions belong to.
 * @param testCases - Normalized test case models from the test runner.
 * @returns {void}
 */
export function insertTestCasesAndAttachments(
  db: SqliteDatabase,
  runId: string,
  testCases: TestCaseModel[]
): void {
  if (testCases.length === 0) {
    return;
  }

  const insertTestStmt = db.prepare(`
    INSERT INTO history_test_cases (
      run_id, file, suite, title, project, status,
      duration_ms, attempts, failed_attempts, passed_on_retry,
      error_message, error_stack, error_file, error_line, tags,
      steps_json, failed_attempts_json, stdout_json, stderr_json
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?
    )
  `);

  const insertAttachmentStmt = db.prepare(`
    INSERT INTO history_attachments (
      run_id, test_file, test_title, test_status, project,
      name, content_type, file_path, body_text
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?
    )
  `);

  for (const tc of testCases) {
    insertTestCase(insertTestStmt, runId, tc);
    insertAttachments(insertAttachmentStmt, runId, tc);
  }
}
