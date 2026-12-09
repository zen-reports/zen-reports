import { expect, test } from 'vitest';
import {
  buildTerminalFooterHints,
  calculatePassRate,
  escapeHTML,
  formatDate,
  formatDateLocal,
  formatDateParts,
  formatDateRange,
  formatDuration,
  formatDurationVerbose,
  generateTerminalSummaryTable,
  truncateFileName,
  truncateMiddlePath,
} from '../src/index';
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

  test('generateTerminalSummaryTable renders header fields and status columns', () => {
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
      executionEnvironment: 'ci',
      testEnvironment: 'staging',
    };

    const table = generateTerminalSummaryTable(summary, 'Acme', 'Run #1', 'arpan');
    expect(table).toContain('Test Summary\n============\n');
    expect(table).toMatch(/^Project:\s+Acme$/m);
    expect(table).toMatch(/^Test Run Name:\s+Run #1$/m);
    expect(table).toMatch(/^Executed by:\s+arpan$/m);
    expect(table).toMatch(/^Execution Environment:\s+CI$/m);
    expect(table).toMatch(/^Test Environment:\s+staging$/m);
    expect(table).toMatch(/^Test Environment:\s+staging\n\n\+---/m);
    expect(table).toContain('FAILED');
    expect(table).toContain('| Total | Passed | Flaky |');
    expect(table).toContain('| 10    | 8      | 1     | 1      |');
  });

  test('generateTerminalSummaryTable omits executor line and defaults unset fields', () => {
    const summary: ResultSummary = {
      total: 1,
      passed: 1,
      failed: 0,
      flaky: 0,
      timedOut: 0,
      skipped: 0,
      interrupted: 0,
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T00:01:00.000Z',
      duration: 60000,
      numberOfProjects: 1,
    };

    const table = generateTerminalSummaryTable(summary, 'Acme');
    expect(table).toContain('Test Summary\n============\n');
    expect(table).toMatch(/^Test Run Name:\s+Test Run$/m);
    expect(table).not.toMatch(/Executed by:/);
    expect(table).toMatch(/^Execution Environment:\s+Unknown$/m);
    expect(table).toMatch(/^Test Environment:\s+Not configured$/m);
    expect(table).toMatch(/^Test Environment:\s+Not configured\n\n\+---/m);
    expect(table).toContain('PASSED');
  });

  test('calculatePassRate handles edge cases without false 0% or 100%', () => {
    expect(calculatePassRate(0, 0)).toBeNull();
    expect(calculatePassRate(1999, 2000)).toBe(99);
    expect(calculatePassRate(1, 2000)).toBe(1);
    expect(calculatePassRate(3, 4)).toBe(75);
  });

  test('escapeHTML escapes &, <, >, ", and single quotes', () => {
    expect(escapeHTML(`<div class="a" data-x='b'>&</div>`)).toBe(
      '&lt;div class=&quot;a&quot; data-x=&#39;b&#39;&gt;&amp;&lt;/div&gt;'
    );
  });

  test('formatDuration and formatDurationVerbose format ms, s, and m+s', () => {
    expect(formatDuration(450)).toBe('450ms');
    expect(formatDuration(5000)).toBe('5s');
    expect(formatDuration(195000)).toBe('3m 15s');

    expect(formatDurationVerbose(null)).toBe('0ms');
    expect(formatDurationVerbose(undefined)).toBe('0ms');
    expect(formatDurationVerbose(Number.NaN)).toBe('0ms');
    expect(formatDurationVerbose(450)).toBe('450ms');
    expect(formatDurationVerbose(2400)).toBe('2.4s');
  });

  test('formatDate, formatDateLocal, formatDateParts, and formatDateRange format ISO timestamps', () => {
    const iso1 = '2026-09-20T05:38:12.000Z';
    const iso2 = '2026-09-20T05:40:26.000Z';
    const isoNextDay = '2026-09-21T06:00:00.000Z';

    expect(formatDate(iso1)).toContain('·');
    expect(formatDateLocal(iso1)).toContain('·');

    const [datePart, timePart] = formatDateParts(iso1);
    expect(datePart).toMatch(/2026/);
    expect(timePart).toMatch(/\d{2}:\d{2}/);

    expect(formatDateRange('')).toBe('');
    expect(formatDateRange('invalid-date')).toBe('invalid-date');
    expect(formatDateRange(iso1)).toBe(formatDate(iso1));
    expect(formatDateRange(iso1, 'invalid-end')).toBe(formatDate(iso1));
    expect(formatDateRange(iso1, iso2)).toContain('•');
    expect(formatDateRange(iso1, isoNextDay)).toContain('–');
  });

  test('truncateFileName preserves extension and handles short maxLength', () => {
    expect(truncateFileName('short.ts', 40)).toBe('short.ts');
    const truncated = truncateFileName('very-long-authentication-checkout-flow.spec.ts', 25);
    expect(truncated.length).toBeLessThanOrEqual(25);
    expect(truncated).toContain('...');
    expect(truncated.endsWith('.ts')).toBe(true);

    const tiny = truncateFileName('abcdef.spec.ts', 8);
    expect(tiny).toContain('...');
    expect(tiny.endsWith('.ts')).toBe(true);
  });

  test('truncateMiddlePath handles 3-segment paths', () => {
    expect(truncateMiddlePath('/src/foo.ts')).toBe('/src/foo.ts');
    expect(truncateMiddlePath('src/mid/foo.ts')).toBe('src/.../foo.ts');
  });

  test('buildTerminalFooterHints groups hints with the environment hint first', () => {
    const environmentHint =
      '💡 Configure the "testEnvironment" option in your reporter configuration (or set the ZEN_REPORTER_ENV environment variable) to provide a Test Environment value.';
    expect(buildTerminalFooterHints(undefined)).toEqual([environmentHint]);
    expect(buildTerminalFooterHints('staging')).toEqual([]);
    expect(buildTerminalFooterHints('staging', '💡 Run "npx zr show"')).toEqual([
      '💡 Run "npx zr show"',
    ]);
    expect(buildTerminalFooterHints(undefined, '💡 Run "npx zr show"')).toEqual([
      environmentHint,
      '💡 Run "npx zr show"',
    ]);
  });

  test('generateTerminalSummaryTable flattens multi-line header values', () => {
    const summary: ResultSummary = {
      total: 1,
      passed: 1,
      failed: 0,
      flaky: 0,
      timedOut: 0,
      skipped: 0,
      interrupted: 0,
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T00:01:00.000Z',
      duration: 60000,
      numberOfProjects: 1,
    };

    const table = generateTerminalSummaryTable(summary, 'Acme', 'Run #1\nline two');
    expect(table).toMatch(/^Test Run Name:\s+Run #1 line two$/m);
    expect(table).not.toContain('\nline two');
  });
});
