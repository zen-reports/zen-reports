import type { ResultSummary } from '@zen-reports/zen-core';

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
