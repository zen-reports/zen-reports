import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { existsSync } from 'fs';
import * as path from 'path';
import { resolveConfig } from '../src/lib/reporter';

const dbPath = path.resolve(process.cwd(), resolveConfig().outputDir, 'history.db');

/**
 * Deterministic cross-run flaky generator for the history tab.
 *
 * Flakiness is computed on final per-run outcomes: a test is flaky if it
 * ended failed/timedOut in some run and passed in another. This test flips
 * its outcome on every run: the number of previously completed runs is the
 * count of rows in the `history_runs` table of `<outputDir>/history.db`
 * (each finished run's onTestRunEnd writes exactly one). Even count ->
 * pass, odd count -> fail.
 *
 * The body is a pure read of the history database — no state is mutated
 * during the test, so both browser projects and both retry attempts observe
 * the same outcome within a run; only the next run sees the flipped result.
 */
test('flaky across runs (alternates pass/fail per run)', () => {
  const completed = countCompletedRuns();

  const shouldFail = completed % 2 === 1;
  expect(
    shouldFail,
    `run #${completed + 1}: expected to ${shouldFail ? 'fail' : 'pass'} (parity of ${completed} prior runs)`
  ).toBe(false);
});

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

/**
 * Random flakiness: passes 1/3 of the time, independent per run.
 * Unlike the deterministic alternation above, this gives the history a
 * mixed pass/fail pattern that does not reset on a fixed cadence.
 */
test('flaky random (fails unless the random pick is 1)', () => {
  const valuesToPickFrom = [1, 2, 3];
  const pickIndex = Math.floor(Math.random() * 3);
  const pick = valuesToPickFrom.at(pickIndex);

  expect(pick, `random pick was ${pick}, expected 1`).toBe(1);
});
