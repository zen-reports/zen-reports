/**
 * Annotation/skip fixtures for the Zen Vitest reporter.
 *
 * This is the Vitest port of `packages/reporter-playwright/tests/annotations.spec.ts`:
 * - conditional skip mirroring `test.skip(process.env.CI, ...)` via the `skip`
 *   test option (Vitest has no `it.skipIf(condition)` API);
 * - `it.todo` mirroring `test.fixme`.
 *
 * Note: the reporter does not ingest Vitest test annotations yet, so the
 * `test.info().annotations` equivalents from the Playwright spec are
 * intentionally not ported here.
 */
import { expect, it } from 'vitest';

const isCi = process.env.CI === 'true' || process.env.CI === '1';

it('skips when running in CI', { skip: isCi }, () => {
  expect(true).toBe(true);
});

it.todo('todo test (mirrors test.fixme)', () => {
  // Body is never executed for todo tests.
});
