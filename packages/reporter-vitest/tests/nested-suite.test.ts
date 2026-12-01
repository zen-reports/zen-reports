/**
 * Nested suite fixture for the Zen Vitest reporter.
 *
 * This is the Vitest port of `packages/reporter-playwright/tests/nested-suite.spec.ts`:
 * tests grouped inside nested `describe` blocks. Unlike Playwright, the Vitest
 * reporter has no step/suite hierarchy — nested `describe` blocks are flattened
 * into a single per-module suite, so all cases below appear under one
 * `tests/nested-suite.test.ts` suite in the report with their full nesting
 * visible only in the case titles.
 */
import { describe, expect, it } from 'vitest';

describe('Tests in nested suite', { tags: ['nested-suite'] }, () => {
  it('top-level case', () => {
    expect(1 + 1).toBe(2);
  });

  describe('inner suite', () => {
    it('second-level case', async () => {
      const value = await Promise.resolve(42);
      expect(value).toBe(42);
    });

    describe('deepest suite', () => {
      it('third-level case', () => {
        console.log('Nested case logging for reporter capture');
        expect(true).toBe(true);
      });
    });
  });
});
