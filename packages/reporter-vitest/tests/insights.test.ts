import { describe, expect, it } from 'vitest';

describe('ZenVitestReporter insights fixtures', { tags: ['insights'] }, () => {
  it('exhibits flaky behavior across runs', () => {
    expect(Math.random()).toBeGreaterThan(0.5);
  });

  it('regresses when VITEST_REGRESS=1', () => {
    expect(process.env.VITEST_REGRESS).not.toBe('1');
  });
});
