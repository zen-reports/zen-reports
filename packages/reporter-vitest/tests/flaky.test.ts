/**
 * Deterministic cross-run flaky fixture for the Zen Vitest reporter.
 *
 * This is the Vitest port of `packages/reporter-playwright/tests/flaky.spec.ts`:
 * a test that deterministically fails on every other run. The Playwright
 * original counts completed runs via `zen-report/runs/*.jsonl` files; the
 * current reporters no longer write those legacy JSONL files (they are
 * migrated into `history.db`), so this port counts completed runs in the
 * `history_runs` table instead. Each completed run's `onTestRunEnd` writes
 * exactly one row there, so the parity alternates: run #1 passes, run #2
 * fails, run #3 passes, and so on.
 *
 * The test body is a pure read of the history database, so both attempts of
 * a retry (if ever configured) would observe the same result.
 */
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'fs';
import * as path from 'path';
import { expect, it } from 'vitest';
import vitestConfig from '../vitest.config.ts';
import { ZenVitestReporter } from '../src/lib/reporter';

// Derives the history database path from the ZenVitestReporter options
// declared in vitest.config.ts — the same resolution the reporter itself
// performs (`outputDir ?? 'zen-report')` — instead of hardcoding the
// directory name.
const rawReporters = vitestConfig.test?.reporters;
const reporterList = Array.isArray(rawReporters) ? rawReporters : [];
const zenReporter = reporterList.find(
  (r): r is ZenVitestReporter => r instanceof ZenVitestReporter
);
const outputDir = zenReporter?.options.outputDir ?? 'zen-report';
const dbPath = path.resolve(process.cwd(), outputDir, 'history.db');

/**
 * Counts completed test runs stored in the local history database.
 *
 * @returns The number of completed runs (0 when no history exists yet).
 */
function countCompletedRuns(): number {
  if (!existsSync(dbPath)) {
    return 0;
  }
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare('SELECT COUNT(*) AS count FROM history_runs').get() as { count: number };
    return row.count;
  } finally {
    db.close();
  }
}

it('alternates pass/fail across runs (deterministic cross-run flaky)', { tags: ['flaky'] }, () => {
  const completed = countCompletedRuns();
  const shouldFail = completed % 2 === 1;
  expect(
    shouldFail,
    `run #${completed + 1}: expected to ${shouldFail ? 'fail' : 'pass'} (parity of ${completed} prior runs)`
  ).toBe(false);
});
