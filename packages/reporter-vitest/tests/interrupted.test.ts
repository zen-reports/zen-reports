/**
 * Interrupted fixture for the Zen Vitest reporter.
 *
 * This is the Vitest port of `packages/reporter-playwright/tests/interrupted.spec.ts`:
 * an intentionally failing test whose error text signals an interruption.
 * Vitest has no `testInfo.status = 'interrupted'` API, so the fixture throws
 * an abort-style error and relies on the reporter's `isInterruptedFailure`
 * mapping (abort/interrupt) to surface the case with the dedicated
 * `interrupted` status in the report.
 */
import { it } from 'vitest';

// eslint-disable-next-line vitest/expect-expect -- Intentional interrupted fixture
it('should be interrupted', { tags: ['interrupted'] }, () => {
  console.log('Simulating test interruption via an abort-style error');
  throw new Error('Test execution was interrupted');
});
