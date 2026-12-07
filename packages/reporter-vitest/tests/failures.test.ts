/**
 * Intentionally failing fixtures for the Zen Vitest reporter.
 *
 * This is the Vitest port of `packages/reporter-playwright/tests/failures.spec.ts`
 * and demonstrates how Zen Reports surfaces failing, skipped, todo and
 * timed-out test cases in the report.
 *
 * Known reporter gaps that show up here:
 * - timeouts render as plain failures (`summary.timedOut` is hardcoded to 0);
 * - `it.fails` inverts semantics: the test is reported as *passed* when the
 *   body throws, unlike a plain `test.fail` fixture in the Playwright spec.
 */
import { expect, it } from 'vitest';

/**
 * Resolves after the given delay.
 *
 * @param ms - Delay in milliseconds.
 * @returns A promise that resolves after the delay.
 */
function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

it('fails with an assertion error', { tags: ['failures'] }, () => {
  console.log('Intentionally failing test for the report fixture');
  console.error('Expected 2 to equal 3');
  expect(1 + 1).toBe(3);
});

it.fails('it.fails passes when the body throws', { tags: ['failures'] }, () => {
  expect(1).toBe(2);
});

it.todo('to be fixed (todo mirrors test.fixme)', { tags: ['failures'] });

// eslint-disable-next-line vitest/no-disabled-tests -- Intentional skipped fixture
it.skip('skipped test', { tags: ['failures'] }, () => {
  expect(true).toBe(true);
});

// eslint-disable-next-line vitest/expect-expect -- Intentional timeout fixture
it(
  'times out (rendered as a plain failure by the reporter)',
  { timeout: 1200, tags: ['failures'] },
  async () => {
    await sleep(5000);
  }
);
