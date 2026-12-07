/**
 * Retry fixture for the Zen Vitest reporter.
 *
 * This is the Vitest port of `packages/reporter-playwright/tests/retry.spec.ts`:
 * the test fails on its first attempt and passes on its retry (`{ retry: 1 }`),
 * letting the reporter synthesize `attempts: 2` plus a `failedAttempts` entry
 * from the pass-with-retry diagnostics.
 *
 * A counter file inside the report output directory survives across runs, so
 * the first attempt of the *first* run fails and every attempt after that
 * passes (the counter is reset by the passing attempt).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import * as path from 'path';
import { expect, it } from 'vitest';

const counterDir = path.resolve(process.cwd(), 'zen-report');
const counterFile = path.join(counterDir, '_retry_counter');

it('passes after one failed attempt (retry: 1)', { retry: 1, tags: ['retry'] }, () => {
  const attempts = existsSync(counterFile) ? Number(readFileSync(counterFile, 'utf8')) : 0;
  if (attempts === 0) {
    if (!existsSync(counterDir)) {
      mkdirSync(counterDir, { recursive: true });
    }
    writeFileSync(counterFile, '1');
    // eslint-disable-next-line vitest/no-conditional-expect -- Intentional flaky retry fixture
    expect(1, 'first attempt is intentionally failed').toBe(2);
  }
  expect(1).toBe(1);
  rmSync(counterFile);
});
