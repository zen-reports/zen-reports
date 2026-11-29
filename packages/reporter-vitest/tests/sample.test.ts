import { describe, expect, it } from 'vitest';

describe('ZenVitestReporter sample suite', () => {
  it('passes a basic assertion', () => {
    expect(1 + 1).toBe(2);
  });

  it('runs multiple assertions and async work', async () => {
    const items = ['alpha', 'beta', 'gamma'];
    expect(items).toHaveLength(3);

    const upper = await Promise.resolve(items.map((item) => item.toUpperCase()));
    expect(upper).toEqual(['ALPHA', 'BETA', 'GAMMA']);
    expect(upper[0]).toBe('ALPHA');
  });

  it('logs to stdout and stderr', () => {
    console.log('Sample stdout message from Vitest test');
    console.error('Sample stderr message from Vitest test');
    expect(true).toBe(true);
  });

  let retryAttempt = 0;
  it('retries once before passing', { retry: 1 }, () => {
    retryAttempt += 1;
    expect(retryAttempt).toBeGreaterThan(1);
  });
});
