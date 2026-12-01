/**
 * Annotation/skip fixtures for the Zen Vitest reporter.
 *
 * This is the Vitest port of `packages/reporter-playwright/tests/annotations.spec.ts`:
 * - conditional skip mirroring `test.skip(process.env.CI, ...)` via the `skip`
 *   test option (Vitest has no `it.skipIf(condition)` API);
 * - `it.todo` mirroring `test.fixme`.
 *
 * The Vitest 5.x `context.annotate` API is exercised by a dedicated test
 * below. The reporter ingests Vitest test `tags` and `context.annotate`
 * annotations into the HTML report, so annotated cases open an expandable
 * detail pane showing their annotations alongside stdout, stderr, errors,
 * and retry attempts.
 */
import { expect, it } from 'vitest';

const isCi = process.env.CI === 'true' || process.env.CI === '1';

it('skips when running in CI', { skip: isCi, tags: ['annotations'] }, () => {
  expect(true).toBe(true);
});

it.todo('todo test (mirrors test.fixme)', { tags: ['annotations'] }, () => {
  // Body is never executed for todo tests.
});

it('records a test annotation via context.annotate', { tags: ['annotations'] }, async (context) => {
  await context.annotate('Vitest 5.x test annotation fixture', 'info');
  expect(true).toBe(true);
});
