import { expect, test } from 'vitest';
import { generateTerminalSummaryTable, truncateMiddlePath } from '../src/index';
import type { ResultSummary } from '../src/index';

test.describe('Formatters & Windows Path Tests', () => {
  test('truncateMiddlePath truncates POSIX paths with > 3 segments', () => {
    expect(truncateMiddlePath('src/components/shared/Button.tsx')).toBe('src/.../Button.tsx');
    expect(truncateMiddlePath('/usr/local/share/app/main.ts')).toBe('/usr/.../main.ts');
  });

  test('truncateMiddlePath preserves short POSIX paths', () => {
    expect(truncateMiddlePath('')).toBe('');
    expect(truncateMiddlePath('foo.ts')).toBe('foo.ts');
    expect(truncateMiddlePath('src/foo.ts')).toBe('src/foo.ts');
  });

  test('truncateMiddlePath handles Windows backslash paths correctly', () => {
    expect(truncateMiddlePath('C:\\Users\\arpan\\project\\tests\\foo.spec.ts')).toBe(
      'C:\\...\\foo.spec.ts'
    );
    expect(truncateMiddlePath('tests\\nested\\deep\\bar.spec.ts')).toBe('tests\\...\\bar.spec.ts');
    expect(truncateMiddlePath('tests\\bar.spec.ts')).toBe('tests\\bar.spec.ts');
  });

  test('generateTerminalSummaryTable renders title line and status columns', () => {
    const summary: ResultSummary = {
      total: 10,
      passed: 8,
      failed: 1,
      flaky: 1,
      timedOut: 0,
      skipped: 0,
      interrupted: 0,
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T00:01:00.000Z',
      duration: 60000,
      numberOfProjects: 1,
      workers: 1,
    };

    const table = generateTerminalSummaryTable(summary, 'Acme', 'Run #1', 'arpan');
    expect(table).toContain('Test Summary: Acme — Run #1 (Executed by arpan)');
    expect(table).toContain('FAILED');
    expect(table).toContain('| Total | Passed | Flaky |');
    expect(table).toContain('| 10    | 8      | 1     | 1      |');
  });
});
