import { describe, expect, it } from 'vitest';
import {
  computeCoveragePct,
  MAX_COVERAGE_FILE_PATH_LENGTH,
  normalizeCoverageFilePath,
} from '../src/types/coverage.js';

describe('coverage core helpers', () => {
  it('computes rounded percentages and returns null when total is zero', () => {
    expect(computeCoveragePct(0, 0)).toBeNull();
    expect(computeCoveragePct(5, 0)).toBeNull();
    expect(computeCoveragePct(1, 3)).toBe(33.33);
    expect(computeCoveragePct(2, 3)).toBe(66.67);
    expect(computeCoveragePct(10, 10)).toBe(100);
    expect(computeCoveragePct(15, 10)).toBe(100);
    expect(computeCoveragePct(-2, 10)).toBe(0);
  });

  it('normalizes valid POSIX relative paths and rejects traversal or invalid paths', () => {
    expect(normalizeCoverageFilePath('./src\\utils\\math.ts')).toBe('src/utils/math.ts');
    expect(normalizeCoverageFilePath('packages/ui/src/App.tsx')).toBe('packages/ui/src/App.tsx');
    expect(normalizeCoverageFilePath('../secret.ts')).toBeNull();
    expect(normalizeCoverageFilePath('src/../secret.ts')).toBeNull();
    expect(normalizeCoverageFilePath('/abs/path.ts')).toBeNull();
    expect(normalizeCoverageFilePath('C:\\win\\path.ts')).toBeNull();
    expect(normalizeCoverageFilePath('')).toBeNull();
    expect(normalizeCoverageFilePath('a'.repeat(MAX_COVERAGE_FILE_PATH_LENGTH + 1))).toBeNull();
  });
});
