import type { ResultSummary, TestCase } from '@zen-reports/zen-core';

/**
 * Normalizes a persisted or inferred test runner identifier.
 *
 * @param runner - Explicit runner discriminator from storage or payload.
 * @param summary - Optional run summary used to infer the runner from version fields.
 * @returns `'playwright'`, `'vitest'`, or `undefined` when unknown.
 */
export function normalizeRunner(
  runner: unknown,
  summary?: Pick<ResultSummary, 'playwrightVersion' | 'vitestVersion'>
): 'playwright' | 'vitest' | undefined {
  if (runner === 'playwright' || runner === 'vitest') {
    return runner;
  }
  if (summary?.vitestVersion) {
    return 'vitest';
  }
  if (summary?.playwrightVersion) {
    return 'playwright';
  }
  return undefined;
}

/**
 * Exact ordered field list for a single history row (single source of truth
 * for the JSONL row shape that DuckDB's read_json consumes).
 */
export const RUN_ROW_FIELDS: string[] = [
  'run_id',
  'run_name',
  'project_name',
  'started_at',
  'ended_at',
  'run_duration_ms',
  'run_sequential_duration_ms',
  'run_total',
  'run_passed',
  'run_flaky',
  'run_failed',
  'run_skipped',
  'run_timed_out',
  'run_interrupted',
  'run_workers',
  'run_projects',
  'step_assertions',
  'step_actions',
  'step_network',
  'step_hooks',
  'step_waits',
  'step_others',
  'file',
  'suite',
  'title',
  'project',
  'status',
  'duration_ms',
  'attempts',
  'failed_attempts',
  'passed_on_retry',
  'error_message',
  'error_stack',
  'error_file',
  'error_line',
  'tags',
];

/**
 * Converts a string into a URL/file-safe slug.
 * Lowercases, trims, replaces non-alphanumeric sequences with a hyphen, and strips leading/trailing hyphens.
 *
 * @param name - The input string to slugify.
 * @returns The slugified string.
 */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Derives a deterministic project identifier from a project name using `slugify`,
 * falling back to `'default-project'` when the slugified result is empty.
 *
 * @param projectName - The resolved project name.
 * @returns A non-empty, URL/file-safe project identifier.
 */
export function deriveProjectId(projectName: string): string {
  return (typeof projectName === 'string' ? slugify(projectName) : '') || 'default-project';
}

/**
 * Generates a run identifier.
 *
 * When an explicit `explicitRunId` is provided (e.g. `GITHUB_RUN_ID` or
 * `ZEN_REPORTER_RUN_ID`), it is used as a *prefix*; the slugified test run
 * name and shard suffix are still appended so that different suites or
 * shards within the same CI run do not collide on the server's `runId`
 * upsert. Otherwise the ID is derived from the start timestamp, run name,
 * and shard configuration.
 * The explicit id is slugified so that unsafe characters (spaces, `__`, `/`,
 * `::`, ...) cannot make the composed id ambiguous; numeric CI ids such as
 * `GITHUB_RUN_ID` pass through unchanged.
 *
 * @param startedAtIso - The ISO formatted start timestamp of the test run.
 * @param testRunName - The name of the test run.
 * @param shard - Optional shard metadata containing current shard index and total shard count.
 * @param explicitRunId - Optional explicit run identifier used as a prefix instead of the start timestamp.
 * @returns The formatted run identifier.
 */
export function buildRunId(
  startedAtIso: string,
  testRunName: string,
  shard: { current: number; total: number } | null | undefined,
  explicitRunId?: string
): string {
  const name = slugify(testRunName) || 'run';
  const shardSuffix = shard && shard.total > 1 ? `__shard${shard.current}of${shard.total}` : '';

  // Slugify the explicit id so unsafe/ambiguous characters (spaces, '__',
  // '::', '/', ...) cannot leak into the composed run id. Numeric CI ids
  // such as GITHUB_RUN_ID pass through unchanged.
  const explicit = explicitRunId ? slugify(explicitRunId) : '';
  const base = explicit || startedAtIso.replace(/[:.]/g, '-');
  return `${base}__${name}${shardSuffix}`;
}

/**
 * Flattens test run metadata and individual test cases into single-row records for historical indexing.
 * Ensures uniform JSON schema formatting for DuckDB queries.
 *
 * @param runId - Unique identifier of the run.
 * @param testRunName - Name of the test run.
 * @param projectName - Name of the project.
 * @param summary - Execution result summary statistics.
 * @param endedAt - ISO formatted end timestamp of the test run.
 * @param testCases - List of test case result models.
 * @returns Array of record objects conforming to `RUN_ROW_FIELDS`.
 */
export function flattenRunRows(
  runId: string,
  testRunName: string,
  projectName: string,
  summary: ResultSummary,
  endedAt: string,
  testCases: TestCase[],
  stepCategories?: Record<string, number>
): Record<string, unknown>[] {
  const runLevel: Record<string, unknown> = {
    run_id: runId,
    run_name: testRunName,
    project_name: projectName,
    started_at: summary.startTime,
    ended_at: endedAt,
    run_duration_ms: summary.duration,
    run_sequential_duration_ms: summary.totalSequentialDuration ?? null,
    run_total: summary.total,
    run_passed: summary.passed,
    run_flaky: summary.flaky ?? 0,
    run_failed: summary.failed,
    run_skipped: summary.skipped,
    run_timed_out: summary.timedOut,
    run_interrupted: summary.interrupted ?? 0,
    run_workers: summary.workers ?? null,
    run_projects: summary.numberOfProjects,
    step_assertions: stepCategories?.assertions ?? 0,
    step_actions: stepCategories?.actions ?? 0,
    step_network: stepCategories?.network ?? 0,
    step_hooks: stepCategories?.hooks ?? 0,
    step_waits: stepCategories?.waits ?? 0,
    step_others: stepCategories?.others ?? 0,
  };

  if (testCases.length === 0) {
    // Ensure every schema column exists even when there are no test rows, so
    // DuckDB's read_json still sees a uniform schema.
    const row: Record<string, unknown> = {};

    for (const field of RUN_ROW_FIELDS) {
      row[field] = (runLevel as Record<string, unknown>)[field] ?? null;
    }

    return [row];
  }

  return testCases.map((tc) => {
    const row: Record<string, unknown> = { ...runLevel };

    row.file = tc.fileName;
    row.suite = (tc.describePath?.length ? tc.describePath.join(' > ') : tc.parent) || '';
    row.title = tc.title;
    row.project = tc.project;
    row.status = tc.status;
    row.duration_ms = Math.round(tc.duration);
    row.attempts = tc.attempts ?? 0;
    row.failed_attempts = tc.failedAttempts?.length ?? 0;
    row.passed_on_retry = (tc.attempts ?? 0) > 1 && tc.status === 'passed';
    row.error_message = tc.errors?.[0]?.message ?? null;
    row.error_stack = tc.errors?.[0]?.stack ?? null;
    row.error_file = tc.errors?.[0]?.location?.file ?? null;
    row.error_line = tc.errors?.[0]?.location?.line ?? null;
    row.tags = tc.tags ?? [];

    return row;
  });
}
