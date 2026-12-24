import { buildSuitesFromCases } from '@zen-reports/zen-core';
import type { Attachment, ReportData, ResultSummary, TestRun } from '@zen-reports/zen-core';
import type { TestCase as TestCaseModel } from '@zen-reports/zen-core';
import { normalizeRunner } from '../../runHistory.js';
import { aggregateAttachmentNotices } from '../attachmentNotices.js';
import { parseAttachmentNotices, parseStringArray } from './coerce.js';
import type { SqliteDatabase } from './types.js';

/**
 * Attachment row shape returned by the `history_attachments` query.
 */
interface AttachmentRow extends Record<string, unknown> {
  test_file: string;
  test_title: string;
  project: string | null;
  name: string | null;
  content_type: string | null;
  file_path: string | null;
  body_text: string | null;
}

/**
 * Test case row shape returned by the `history_test_cases` query.
 */
type TestCaseRow = Record<string, unknown>;

/**
 * Groups attachment rows by the test case key they belong to.
 *
 * The key includes the project when present so attachments from same-named tests in different
 * projects are not conflated.
 *
 * @param attachmentRows - Raw attachment rows for a single run.
 * @returns Map from test key to its attachments.
 */
function groupAttachmentsByTest(attachmentRows: AttachmentRow[]): Map<string, Attachment[]> {
  const attachmentsByTest = new Map<string, Attachment[]>();
  for (const att of attachmentRows) {
    const proj = att.project ? String(att.project) : '';
    const key = proj
      ? `${att.test_file}|${att.test_title}|${proj}`
      : `${att.test_file}|${att.test_title}`;
    if (!attachmentsByTest.has(key)) {
      attachmentsByTest.set(key, []);
    }
    attachmentsByTest.get(key)!.push({
      name: String(att.name || 'attachment'),
      contentType: att.content_type ? String(att.content_type) : 'application/octet-stream',
      path: att.file_path ? String(att.file_path) : null,
      body: att.body_text ? String(att.body_text) : null,
    });
  }
  return attachmentsByTest;
}

/**
 * Reconstructs one persisted test case execution into the public `TestCase` model.
 *
 * @param tc - Raw `history_test_cases` row.
 * @param attachmentsByTest - Attachments grouped by test key for the enclosing run.
 * @returns Normalized test case model.
 */
function toTestCase(tc: TestCaseRow, attachmentsByTest: Map<string, Attachment[]>): TestCaseModel {
  const suiteStr = String(tc.suite || '');
  const describePath = suiteStr ? suiteStr.split(' > ') : [];
  // Guarded like the other JSON columns: malformed tags degrade to [] instead of throwing.
  const tags: string[] = parseStringArray(tc.tags) ?? [];
  const proj = tc.project ? String(tc.project) : '';
  const testKeyWithProject = proj ? `${tc.file}|${tc.title}|${proj}` : `${tc.file}|${tc.title}`;
  const fallbackKey = `${tc.file}|${tc.title}`;
  const attachments =
    attachmentsByTest.get(testKeyWithProject) ||
    (attachmentsByTest.has(fallbackKey) ? attachmentsByTest.get(fallbackKey)! : []);

  const status = String(tc.status || 'passed') as TestCaseModel['status'];

  const errors: TestCaseModel['errors'] = tc.error_message
    ? [
        {
          name: 'Error',
          message: String(tc.error_message),
          stack: String(tc.error_stack || ''),
          location: tc.error_file
            ? {
                file: String(tc.error_file),
                line: Number(tc.error_line || 0),
                column: 0,
              }
            : null,
          snippet: '',
          cause: null,
        },
      ]
    : undefined;

  let steps: TestCaseModel['steps'] = [];
  if (tc.steps_json) {
    try {
      steps = JSON.parse(String(tc.steps_json));
    } catch {
      steps = [];
    }
  }

  let failedAttempts: TestCaseModel['failedAttempts'] = undefined;
  if (tc.failed_attempts_json) {
    try {
      failedAttempts = JSON.parse(String(tc.failed_attempts_json));
    } catch {
      failedAttempts = undefined;
    }
  }

  let stdout: string[] = [];
  if (tc.stdout_json) {
    try {
      stdout = JSON.parse(String(tc.stdout_json));
    } catch {
      stdout = [];
    }
  }

  let stderr: string[] = [];
  if (tc.stderr_json) {
    try {
      stderr = JSON.parse(String(tc.stderr_json));
    } catch {
      stderr = [];
    }
  }

  return {
    title: String(tc.title || ''),
    parent: describePath.length > 0 ? describePath[describePath.length - 1] : '',
    project: String(tc.project || 'default'),
    fileName: String(tc.file || ''),
    status,
    duration: Number(tc.duration_ms || 0),
    steps: steps && steps.length > 0 ? steps : undefined,
    errors,
    stdout: stdout && stdout.length > 0 ? stdout : undefined,
    stderr: stderr && stderr.length > 0 ? stderr : undefined,
    annotations: [],
    attachments: attachments.length > 0 ? attachments : undefined,
    tags,
    describePath,
    attempts: Number(tc.attempts || 1),
    failedAttempts,
  };
}

/**
 * Builds the run `ResultSummary` from a persisted `history_runs` row.
 *
 * @param runRow - Raw run row.
 * @param runnerVersion - Runner version string, if recorded.
 * @returns Result summary mirroring the values captured at run time.
 */
function toResultSummary(
  runRow: Record<string, unknown>,
  runnerVersion: string | undefined
): ResultSummary {
  return {
    total: Number(runRow.run_total || 0),
    passed: Number(runRow.run_passed || 0),
    flaky: Number(runRow.run_flaky || 0),
    failed: Number(runRow.run_failed || 0),
    skipped: Number(runRow.run_skipped || 0),
    timedOut: Number(runRow.run_timed_out || 0),
    interrupted: Number(runRow.run_interrupted || 0),
    startTime: String(runRow.started_at),
    endTime: String(runRow.ended_at),
    duration: Number(runRow.run_duration_ms || 0),
    totalSequentialDuration:
      runRow.run_sequential_duration_ms !== null
        ? Number(runRow.run_sequential_duration_ms)
        : undefined,
    numberOfProjects: Number(runRow.run_projects || 1),
    workers: runRow.run_workers !== null ? Number(runRow.run_workers) : undefined,
    gitBranch: runRow.git_branch ? String(runRow.git_branch) : undefined,
    gitCommit: runRow.git_commit ? String(runRow.git_commit) : undefined,
    gitCommitFull: runRow.git_commit_full ? String(runRow.git_commit_full) : undefined,
    playwrightVersion: runRow.runner === 'vitest' ? undefined : runnerVersion,
    vitestVersion: runRow.runner === 'vitest' ? runnerVersion : undefined,
    osName: runRow.os_name ? String(runRow.os_name) : undefined,
    executionEnvironment: runRow.execution_environment
      ? String(runRow.execution_environment)
      : undefined,
    testEnvironment: runRow.test_environment ? String(runRow.test_environment) : undefined,
  };
}

/**
 * Reconstructs full ReportData for a specific historical test run from SQLite.
 *
 * @param db - Open SQLite database connection.
 * @param runId - The run identifier to look up.
 * @returns ReportData structure ready for dashboard hydration, or null if run is not found.
 */
export function queryRunReport(db: SqliteDatabase, runId: string): ReportData | null {
  const runRow = db.prepare('SELECT * FROM history_runs WHERE run_id = ?').get(runId) as
    Record<string, unknown> | undefined;

  if (!runRow) {
    return null;
  }

  const testCaseRows = db
    .prepare('SELECT * FROM history_test_cases WHERE run_id = ? ORDER BY id ASC')
    .all(runId) as TestCaseRow[];

  const attachmentRows = db
    .prepare('SELECT * FROM history_attachments WHERE run_id = ? ORDER BY id ASC')
    .all(runId) as AttachmentRow[];

  const attachmentsByTest = groupAttachmentsByTest(attachmentRows);
  const testCases: TestCaseModel[] = testCaseRows.map((tc) => toTestCase(tc, attachmentsByTest));

  const suites = buildSuitesFromCases(testCases);

  const runnerVersion = runRow.runner_version ? String(runRow.runner_version) : undefined;
  const summary = toResultSummary(runRow, runnerVersion);
  const runner = normalizeRunner(runRow.runner, summary);

  const attachmentNotices = parseAttachmentNotices(runRow.attachment_notices);
  const rawSystemNotices = parseStringArray(runRow.system_notices) ?? [];
  const derivedSystemNotices = [
    ...rawSystemNotices,
    ...(attachmentNotices ? aggregateAttachmentNotices(attachmentNotices) : []),
  ];

  const testRun: TestRun = {
    summary,
    suites,
    projectName: String(runRow.project_name || 'Zen Reports'),
    testRunName: String(runRow.run_name || runId),
    rawTestRunName: runRow.raw_test_run_name ? String(runRow.raw_test_run_name) : undefined,
    executorName: runRow.executor_name ? String(runRow.executor_name) : undefined,
    executorEmail: runRow.executor_email ? String(runRow.executor_email) : undefined,
    runner,
    enableHistory: 'auto',
    configWarnings: parseStringArray(runRow.config_warnings),
    systemNotices: derivedSystemNotices.length > 0 ? derivedSystemNotices : undefined,
    attachmentNotices,
  };

  return { testRun };
}
