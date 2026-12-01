import { expect, test } from 'vitest';
import { getErrorSignature, normalizeErrorText } from '../src/index';
import type { FailedTest } from '../src/index';

/**
 * Builds a fully typed FailedTest fixture around a message/stack pair.
 *
 * @param message - Raw error message for the fixture.
 * @param stack - Raw stack trace for the fixture.
 * @returns {FailedTest} A complete FailedTest object.
 */
function makeFailedTest(message: string, stack: string): FailedTest {
  return {
    title: 'sig case',
    suiteTitle: 'SigSuite',
    fileName: 'sig.test.ts',
    duration: 1,
    type: 'expect',
    errors: [{ name: 'Error', message, stack, location: null, snippet: '', cause: null }],
    testCase: {
      title: 'sig case',
      parent: 'SigSuite',
      project: 'default',
      fileName: 'sig.test.ts',
      status: 'failed',
      duration: 1,
    },
  };
}

test.describe('errorSignature', () => {
  test('normalizeErrorText masks dynamic tokens with hoisted regexes', () => {
    const rawMsg =
      'Error at 2026-11-01T12:00:00.000Z: failed connecting to localhost:3000 with uuid 12345678-1234-1234-1234-123456789abc after 250ms at ptr 0xdeadbeef at :10:20';
    const rawStack = 'Error: failed\n    at test.spec.ts:15:30\n    at internal/process.js:5:10';

    const normalized = normalizeErrorText(rawMsg, rawStack);
    expect(normalized).toContain('<TIMESTAMP>');
    expect(normalized).toContain('<HOST>');
    expect(normalized).toContain('<UUID>');
    expect(normalized).toContain('<DURATION>');
    expect(normalized).toContain('<PTR>');
    expect(normalized).toContain(':<LINE>:<COL>');
  });

  test('getErrorSignature yields stable hashes for identical normalized failures', () => {
    const a = getErrorSignature(
      makeFailedTest('boom at 2026-01-01T00:00:00.000Z', 'Error: boom\n    at spec.ts:1:1')
    );
    const b = getErrorSignature(
      makeFailedTest('boom at 2026-02-02T00:00:00.000Z', 'Error: boom\n    at spec.ts:9:9')
    );

    expect(a.hash).toBe(b.hash);
    expect(a.shortHash).toBe(`sha256:${a.hash.slice(0, 8)}`);
    expect(a.representativeMessage).toBe('boom at 2026-01-01T00:00:00.000Z');
  });
});
