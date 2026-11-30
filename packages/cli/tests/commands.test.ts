import { expect, test } from 'vitest';

test.describe('Range Selection Parser Tests', () => {
  test('parses single numbers, lists, ranges and "all"', async () => {
    const { parseRangeSelection } = await import('../bin/commands/history.js');

    expect(parseRangeSelection('', 10)).toEqual([]);
    expect(parseRangeSelection('all', 5)).toEqual([1, 2, 3, 4, 5]);
    expect(parseRangeSelection('1', 5)).toEqual([1]);
    expect(parseRangeSelection('1, 3, 5', 10)).toEqual([1, 3, 5]);
    expect(parseRangeSelection('2-4', 10)).toEqual([2, 3, 4]);
    expect(parseRangeSelection('2-4, 8, 12-14', 20)).toEqual([2, 3, 4, 8, 12, 13, 14]);
    // Deduplication and ordering
    expect(parseRangeSelection('5, 2-4, 3, 5-6', 10)).toEqual([2, 3, 4, 5, 6]);
    // Out of bounds / invalid inputs return empty
    expect(parseRangeSelection('0', 10)).toEqual([]);
    expect(parseRangeSelection('15', 10)).toEqual([]);
    expect(parseRangeSelection('5-12', 10)).toEqual([]);
    expect(parseRangeSelection('abc', 10)).toEqual([]);
    expect(parseRangeSelection('1-2-3', 10)).toEqual([]);
  });
});

test.describe('Markdown Summary Generator Tests', () => {
  test('generates markdown summary with environment info strip', async () => {
    const { generateMarkdownSummaryFromReport } = await import('../bin/commands/summary.js');

    const reportData = {
      testRun: {
        projectName: 'Acme Test Suite',
        testRunName: 'Nightly CI',
        summary: {
          total: 10,
          passed: 10,
          failed: 0,
          flaky: 0,
          skipped: 0,
          timedOut: 0,
          interrupted: 0,
          duration: 45000,
          osName: 'Ubuntu Linux',
          playwrightVersion: '1.50.0',
          workers: 4,
          numberOfProjects: 2,
          gitBranch: 'feature/ci-summary',
          gitCommit: 'abc1234',
        },
        suites: [{ title: 'suite1.spec.ts' }, { title: 'suite2.spec.ts' }],
      },
    };

    const md = generateMarkdownSummaryFromReport(reportData);

    expect(md).toContain('### 📊 Test Run Summary: Acme Test Suite — Nightly CI');
    expect(md).toContain(
      '> **OS:** `Ubuntu Linux` | **Playwright:** `v1.50.0` | **Workers:** `4` | **Projects:** `2` | **Files:** `2` | **Branch:** `feature/ci-summary` (`abc1234`)'
    );
    expect(md).toContain('| Status | Duration | Pass Rate | Total | Passed | Flaky | Failed |');
  });

  test('omits environment info strip gracefully when metadata is missing', async () => {
    const { generateMarkdownSummaryFromReport } = await import('../bin/commands/summary.js');

    const reportData = {
      testRun: {
        summary: {
          total: 5,
          passed: 5,
          failed: 0,
          duration: 1200,
        },
      },
    };

    const md = generateMarkdownSummaryFromReport(reportData, '/non/existent/path');
    expect(md).toContain('### 📊 Test Run Summary: Test Automation Project — Test Run');
    expect(md).not.toContain('> **OS:**');
    expect(md).not.toContain('> **Playwright:**');
    expect(md).not.toContain('> **Vitest:**');
    expect(md).not.toContain('>');
  });

  test('falls back to detected vitest version when report has no playwrightVersion', async () => {
    const { generateMarkdownSummaryFromReport } = await import('../bin/commands/summary.js');

    const reportData = {
      testRun: {
        summary: {
          total: 5,
          passed: 5,
          failed: 0,
          duration: 1200,
        },
      },
    };

    const md = generateMarkdownSummaryFromReport(reportData);
    expect(md).toContain('> **Vitest:** `v');
  });
});
