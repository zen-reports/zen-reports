import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SqliteHistoryStore } from '@zen-reports/zen-runtime';
import { handleHistory } from '../bin/commands/history.js';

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
      '> **Projects:** `2` | **Files:** `2` | **Test Environment:** `Not configured`'
    );
    expect(md).toContain(
      '> **Workers:** `4` | **Playwright:** `v1.50.0` | **OS:** `Ubuntu Linux` | **Branch:** `feature/ci-summary` (`abc1234`)'
    );
    expect(md).toContain(
      '> 💡 Configure the "testEnvironment" option in your reporter configuration (or set the ZEN_REPORT_ENV environment variable) to provide a Test Environment value.'
    );
    expect(md).toContain('| Status | Duration | Pass Rate | Total | Passed | Flaky | Failed |');
  });

  test('renders minimal metadata strip when most metadata is missing', async () => {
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
    expect(md).toContain('### 📊 Test Run Summary: Test Automation Project — Test Run');
    expect(md).toContain('> **Test Environment:** `Not configured`');
    expect(md).toContain('> 💡 Configure the "testEnvironment" option');
    expect(md).not.toContain('> **OS:**');
    expect(md).not.toContain('> **Playwright:**');
    expect(md).not.toContain('> **Vitest:**');
    expect(md).not.toContain('> **Workers:**');
  });

  test('shows vitest version from summary when report has no playwrightVersion', async () => {
    const { generateMarkdownSummaryFromReport } = await import('../bin/commands/summary.js');

    const reportData = {
      testRun: {
        summary: {
          total: 5,
          passed: 5,
          failed: 0,
          duration: 1200,
          vitestVersion: '3.0.0',
        },
      },
    };

    const md = generateMarkdownSummaryFromReport(reportData);
    expect(md).toContain('> **Vitest:** `v3.0.0`');
  });
  test('omits the test environment hint when a test environment is configured', async () => {
    const { generateMarkdownSummaryFromReport } = await import('../bin/commands/summary.js');

    const reportData = {
      testRun: {
        summary: {
          total: 5,
          passed: 5,
          failed: 0,
          duration: 1200,
          testEnvironment: 'staging',
        },
      },
    };

    const md = generateMarkdownSummaryFromReport(reportData);
    expect(md).toContain('> **Test Environment:** `staging`');
    expect(md).not.toContain('💡 Configure');
  });
  test('sanitizes unsafe characters in markdown metadata values', async () => {
    const { generateMarkdownSummaryFromReport } = await import('../bin/commands/summary.js');

    const reportData = {
      testRun: {
        projectName: 'My `Project`',
        testRunName: 'Run | one\ntwo',
        executorName: 'Jane | Doe',
        summary: {
          total: 5,
          passed: 5,
          failed: 0,
          duration: 1200,
          osName: 'OS `X`',
          gitBranch: 'release|101',
          testEnvironment: 'st`aging',
        },
      },
    };

    const md = generateMarkdownSummaryFromReport(reportData);
    expect(md).toContain("### 📊 Test Run Summary: My 'Project' — Run ' one two");
    expect(md).toContain("> **Test Environment:** `st'aging`");
    expect(md).toContain("| **Executed by:** `Jane ' Doe`");
    expect(md).toContain("> **OS:** `OS 'X'`");
    expect(md).toContain("| **Branch:** `release'101`");
    expect(md).not.toContain('Run | one\ntwo');
  });
});

/**
 * Shared fixture: a current run with two projects, a flaky pass, a failure, and a skipped test.
 *
 * @returns {object} Report data object shaped like `report.json`.
 */
function makeReportData() {
  return {
    testRun: {
      projectName: 'Acme Test Suite',
      suites: [
        {
          name: 'suite-a',
          cases: [
            {
              title: 'pass1',
              status: 'passed',
              project: 'chromium',
              duration: 1000,
              fileName: 'a.spec.js',
              tags: ['smoke'],
            },
            {
              title: 'flaky1',
              status: 'passed',
              project: 'chromium',
              duration: 2000,
              fileName: 'a.spec.js',
              attempts: 2,
              failedAttempts: [],
            },
            {
              title: 'fail1',
              status: 'failed',
              project: 'chromium',
              duration: 3000,
              fileName: 'b.spec.js',
            },
            {
              title: 'skip1',
              status: 'skipped',
              project: 'firefox',
              duration: 0,
              fileName: 'b.spec.js',
            },
          ],
        },
        {
          name: 'suite-b',
          cases: [
            {
              title: 'pass2',
              status: 'passed',
              project: 'firefox',
              duration: 500,
              fileName: 'c.spec.js',
            },
          ],
        },
      ],
    },
  };
}

test.describe('Summary Breakdown Table Builders', () => {
  test('buildProjectBreakdownRows aggregates per-project metrics like the HTML report', async () => {
    const { buildProjectBreakdownRows } = await import('../bin/commands/summary.js');
    const rows = buildProjectBreakdownRows(makeReportData());

    const chromium = rows.find((r) => r.project === 'chromium')!;
    expect(chromium.total).toBe(3);
    expect(chromium.passed).toBe(1);
    expect(chromium.flaky).toBe(1);
    expect(chromium.failed).toBe(1);
    expect(chromium.executed).toBe(3);
    // (passed + flaky) / total, matching HTML computeProjectStats
    expect(chromium.pass_rate).toBe(67);
    // Skipped tests are excluded from duration aggregates
    expect(chromium.total_duration_ms).toBe(6000);
    expect(chromium.avg_duration_ms).toBe(2000);
    expect(chromium.median_duration_ms).toBe(2000);
    expect(chromium.p95_duration_ms).toBe(3000);
    expect(chromium.min_duration_ms).toBe(1000);
    expect(chromium.max_duration_ms).toBe(3000);
    expect(chromium.unique_files).toBe(2);

    const firefox = rows.find((r) => r.project === 'firefox')!;
    expect(firefox.total).toBe(2);
    expect(firefox.skipped).toBe(1);
    expect(firefox.pass_rate).toBe(50);
    expect(firefox.total_duration_ms).toBe(500);
  });

  test('buildFileBreakdownRows aggregates per-spec-file metrics with flaky-inclusive pass rate', async () => {
    const { buildFileBreakdownRows } = await import('../bin/commands/summary.js');
    const rows = buildFileBreakdownRows(makeReportData());

    const fileA = rows.find((r) => r.file === 'a.spec.js')!;
    expect(fileA.total).toBe(2);
    expect(fileA.passed).toBe(1);
    expect(fileA.flaky).toBe(1);
    expect(fileA.pass_rate).toBe(100);

    const fileB = rows.find((r) => r.file === 'b.spec.js')!;
    expect(fileB.total).toBe(2);
    expect(fileB.failed).toBe(1);
    expect(fileB.skipped).toBe(1);
    expect(fileB.pass_rate).toBe(0);

    const fileC = rows.find((r) => r.file === 'c.spec.js')!;
    expect(fileC.total).toBe(1);
    expect(fileC.pass_rate).toBe(100);

    // Sorted by total test count descending
    expect(rows.map((r) => r.file)).toEqual(['a.spec.js', 'b.spec.js', 'c.spec.js']);
  });

  test('handleSummary --projects prints table and exports CSV', async () => {
    const { handleSummary } = await import('../bin/commands/summary.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-summary-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(join(dir, 'zen-report', 'report.json'), JSON.stringify(makeReportData()));

    const spy = vi.spyOn(console, 'log');

    try {
      await handleSummary(dir, ['--projects']);
      const out = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(out).toContain('chromium');
      expect(out).toContain('firefox');

      await handleSummary(dir, ['--projects', '-e', 'proj.csv']);
      const csvPath = join(dir, 'proj.csv');
      expect(existsSync(csvPath)).toBe(true);
      expect(readFileSync(csvPath, 'utf8')).toContain('chromium');
    } finally {
      spy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('handleSummary --files prints a per-file table and rejects combining with --projects', async () => {
    const { handleSummary } = await import('../bin/commands/summary.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-summary-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(join(dir, 'zen-report', 'report.json'), JSON.stringify(makeReportData()));

    const spy = vi.spyOn(console, 'log');

    try {
      await handleSummary(dir, ['--files']);
      const out = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(out).toContain('a.spec.js');

      await expect(handleSummary(dir, ['--projects', '--files'])).rejects.toThrow(
        'mutually exclusive'
      );
    } finally {
      spy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('buildFailedTestRows and includeFailedTests=false separate failed test rows from CI markdown', async () => {
    const { buildFailedTestRows, generateMarkdownSummaryFromReport } =
      await import('../bin/commands/summary.js');

    const failedCases = Array.from({ length: 18 }, (_, i) => ({
      title: `failing test ${i + 1}`,
      project: i === 0 ? 'unknown' : 'chromium',
      fileName: `spec-${i + 1}.spec.ts`,
      status: i === 17 ? 'timedOut' : i === 16 ? 'interrupted' : 'failed',
      duration: (i + 1) * 100,
    }));

    const reportData = {
      testRun: {
        projectName: 'Acme',
        testRunName: 'Run #1',
        summary: {
          total: 18,
          passed: 0,
          failed: 16,
          timedOut: 1,
          interrupted: 1,
          duration: 5000,
        },
        suites: [{ title: 'suite', cases: failedCases }],
      },
    };

    const fullMd = generateMarkdownSummaryFromReport(reportData);
    expect(fullMd).toContain('#### ❌ Failed Tests (18)');
    expect(fullMd).toContain('- ... and 3 more failed tests');

    const headerOnlyMd = generateMarkdownSummaryFromReport(reportData, {
      includeFailedTests: false,
    });
    expect(headerOnlyMd).toContain('### 📊 Test Run Summary: Acme — Run #1');
    expect(headerOnlyMd).not.toContain('#### ❌ Failed Tests');

    const rows = buildFailedTestRows(reportData);
    expect(rows).toHaveLength(18);
    expect(rows[0]).toEqual({
      project: '',
      file: 'spec-1.spec.ts',
      title: 'failing test 1',
      status: 'failed',
      duration_ms: 100,
    });
    expect(rows[16].status).toBe('interrupted');
    expect(rows[17].status).toBe('timedOut');
  });

  test('handleSummary --interactive renders plain terminal overview and paginates failed tests and breakdowns while default stays Markdown', async () => {
    vi.resetModules();
    const mockSelect = vi.fn();
    vi.doMock('@clack/prompts', () => ({
      select: mockSelect,
      isCancel: (val: unknown) => typeof val === 'symbol',
      log: { info: vi.fn(), warn: vi.fn(), success: vi.fn(), error: vi.fn() },
    }));

    const { handleSummary } = await import('../bin/commands/summary.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-summary-interactive-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });

    const failedCases = Array.from({ length: 18 }, (_, i) => ({
      title:
        i === 0 ? `${'\u001b[31m'}failing test 1${'\u001b[0m'}\nline2` : `failing test ${i + 1}`,
      project: 'chromium',
      fileName: `spec-${i + 1}.spec.ts`,
      status: i === 17 ? 'interrupted' : 'failed',
      duration: 250,
    }));

    const reportData = {
      testRun: {
        projectName: `${'\u001b]0;'}Spoof${'\u0007'}Acme`,
        testRunName: `${'\u009b31m'}Interactive Run`,
        executorName: `${'\u009d0;'}Evil${'\u009c'}Dev`,
        summary: {
          total: 18,
          passed: 0,
          failed: 17,
          interrupted: 1,
          duration: 4500,
          gitBranch: 'feature (wip)',
        },
        suites: [{ title: 'suite', cases: failedCases }],
      },
    };
    writeFileSync(join(dir, 'zen-report', 'report.json'), JSON.stringify(reportData));

    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const origStdinTTY = process.stdin.isTTY;
    const origStdoutTTY = process.stdout.isTTY;

    try {
      // Non-TTY --interactive falls back to non-interactive table without calling clack.select
      Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
      Object.defineProperty(process.stdout, 'isTTY', { value: false, configurable: true });
      await handleSummary(dir, ['--interactive']);
      const nonTtyOut = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(nonTtyOut).toContain('Showing 1-15 of 18 failed tests.');
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('requires a TTY'));
      expect(mockSelect).not.toHaveBeenCalled();

      spy.mockClear();
      warnSpy.mockClear();

      // Direct command keeps CI-ready Markdown capped at 15
      await handleSummary(dir, []);
      const directOut = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(directOut).toContain('#### ❌ Failed Tests (18)');
      expect(directOut).toContain('- ... and 3 more failed tests');
      expect(mockSelect).not.toHaveBeenCalled();

      spy.mockClear();

      // Interactive summary on TTY renders plain terminal header (no raw Markdown) and paginates failed tests
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
      Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
      mockSelect.mockResolvedValueOnce('next').mockResolvedValueOnce('done');
      await handleSummary(dir, ['--interactive', '-e', 'ignored.csv']);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Export to CSV'));
      const interactiveOut = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(interactiveOut).toContain('Test Run Summary: Acme — Interactive Run');
      expect(interactiveOut).toContain('Executed by: Dev');
      expect(interactiveOut).toContain('Branch: feature (wip)');
      expect(interactiveOut).not.toContain('Spoof');
      expect(interactiveOut).not.toContain('\u009b31m');
      expect(interactiveOut).not.toContain('Evil');
      expect(interactiveOut).not.toContain('### 📊');
      expect(interactiveOut).not.toContain('| :----:');
      expect(interactiveOut).not.toContain('... and 3 more failed tests');
      expect(interactiveOut).not.toContain('Use --all or --limit');
      expect(interactiveOut).not.toContain(`${'\u001b[31m'}failing test 1`);
      expect(interactiveOut).toContain('Showing 1-15 of 18 failed tests.');
      expect(interactiveOut).toContain('Showing 16-18 of 18 failed tests.');
      expect(interactiveOut).toContain('interrupted');
      expect(mockSelect).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          message: expect.stringContaining('Paging: 3 more failed tests available.'),
        })
      );

      // --interactive --limit 0 terminates cleanly without looping
      spy.mockClear();
      await handleSummary(dir, ['--projects', '--interactive', '--limit', '0']);
      const zeroOut = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(zeroOut).toContain('Showing 0 of 1 project.');

      // --interactive --export warns and still exports CSV
      await handleSummary(dir, ['--projects', '--interactive', '-e', 'combo.csv']);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('--interactive'));
      expect(existsSync(join(dir, 'combo.csv'))).toBe(true);

      // Interactive --projects and --files route through printPaginatedTable and respect custom cwd on export
      mockSelect.mockResolvedValueOnce('export').mockResolvedValueOnce('done');
      await handleSummary(dir, ['--projects', '--interactive']);
      await handleSummary(dir, ['--files', '--interactive']);
      expect(mockSelect).toHaveBeenCalledTimes(4);
      const exportedFiles = (await import('fs')).readdirSync(join(dir, 'zen-report'));
      expect(exportedFiles.some((f) => f.startsWith('projects_') && f.endsWith('.csv'))).toBe(true);
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: origStdinTTY, configurable: true });
      Object.defineProperty(process.stdout, 'isTTY', { value: origStdoutTTY, configurable: true });
      spy.mockRestore();
      warnSpy.mockRestore();
      vi.doUnmock('@clack/prompts');
      vi.resetModules();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('generateMarkdownSummaryFromReport preserves branch names containing parentheses without commit', async () => {
    const { generateMarkdownSummaryFromReport } = await import('../bin/commands/summary.js');
    const md = generateMarkdownSummaryFromReport({
      testRun: {
        projectName: 'Acme',
        testRunName: 'Branch Test',
        summary: {
          total: 1,
          passed: 1,
          duration: 100,
          gitBranch: 'feature (wip)',
        },
        suites: [],
      },
    });
    expect(md).toContain('**Branch:** `feature (wip)`');
  });

  test('analyticsDisplayMeta preserves trend CSV export slugs with readable paging labels', async () => {
    const { analyticsDisplayMeta } = await import('../bin/commands/history/analyticsTables.js');
    expect(analyticsDisplayMeta('trends', 'passrate')).toEqual({
      emptyMessage: 'No trend data found.',
      entityName: 'pass rate trend points',
      exportSlug: 'pass-rate-trend',
    });
    expect(analyticsDisplayMeta('trends', 'duration')).toEqual({
      emptyMessage: 'No duration trend data found.',
      entityName: 'duration trend points',
      exportSlug: 'duration-trend',
    });
  });
});

test.describe('Report Server History Query Filters', () => {
  test('returns undefined window size and empty filters when no query params are present', async () => {
    const { parseHistoryQueryFilters } = await import('../bin/commands/show.js');

    const parsed = parseHistoryQueryFilters(new URLSearchParams());

    expect(parsed.windowSize).toBeUndefined();
    expect(parsed.filters).toEqual({
      projectId: undefined,
      executionEnvironment: undefined,
      testEnvironment: undefined,
    });
  });

  test('forwards projectId, environments, and window size to the history store', async () => {
    const { parseHistoryQueryFilters } = await import('../bin/commands/show.js');

    const parsed = parseHistoryQueryFilters(
      new URLSearchParams({
        projectId: 'frontend-e2e',
        executionEnvironment: 'ci',
        testEnvironment: 'staging',
        windowSize: '25',
      })
    );

    expect(parsed.windowSize).toBe(25);
    expect(parsed.filters).toEqual({
      projectId: 'frontend-e2e',
      executionEnvironment: 'ci',
      testEnvironment: 'staging',
    });
  });

  test('ignores blank values and non-positive window sizes', async () => {
    const { parseHistoryQueryFilters } = await import('../bin/commands/show.js');

    const parsed = parseHistoryQueryFilters(
      new URLSearchParams({ projectId: '  ', windowSize: '0' })
    );

    expect(parsed.windowSize).toBeUndefined();
    expect(parsed.filters.projectId).toBeUndefined();
  });
});

test.describe('History Query Flag Parser', () => {
  test('returns undefined overrides when no flags are passed', async () => {
    const { parseHistoryQueryOptions } = await import('../bin/commands/history.js');

    expect(parseHistoryQueryOptions(['runs', '--remote'])).toEqual({
      projectId: undefined,
      windowSize: undefined,
      executionEnvironment: undefined,
      testEnvironment: undefined,
    });
  });

  test('parses --project and --window-size into query overrides', async () => {
    const { parseHistoryQueryOptions } = await import('../bin/commands/history.js');

    expect(
      parseHistoryQueryOptions([
        'report',
        '--remote',
        '--project',
        'frontend-e2e',
        '--window-size',
        '25',
      ])
    ).toEqual({
      projectId: 'frontend-e2e',
      windowSize: 25,
      executionEnvironment: undefined,
      testEnvironment: undefined,
    });
  });

  test('rejects a non-positive or non-numeric window size', async () => {
    const { parseHistoryQueryOptions } = await import('../bin/commands/history.js');

    expect(() => parseHistoryQueryOptions(['runs', '--window-size', '0'])).toThrow(
      /Invalid value for --window-size/
    );
    expect(() => parseHistoryQueryOptions(['runs', '--window-size', 'abc'])).toThrow(
      /Invalid value for --window-size/
    );
  });

  test('throws when a flag is missing its value', async () => {
    const { parseHistoryQueryOptions } = await import('../bin/commands/history.js');

    expect(() => parseHistoryQueryOptions(['runs', '--project'])).toThrow(
      /Missing value for --project/
    );
  });
});

test.describe('Summary Remote Fallback (--remote)', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /**
   * Creates a temporary workspace with a remote-mode `.zen-config.json` and no `report.json`.
   *
   * @returns {string} Path to the temporary workspace directory.
   */
  function makeRemoteWorkspace() {
    const dir = mkdtempSync(join(tmpdir(), 'zen-summary-remote-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({
        outputDir: 'zen-report',
        history: { mode: 'remote', serverUrl: 'https://zen.example.com' },
      })
    );
    return dir;
  }

  test('hints at --remote when report.json is missing but remote history is configured', async () => {
    const { handleSummary } = await import('../bin/commands/summary.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = makeRemoteWorkspace();
    try {
      await expect(handleSummary(dir, [])).rejects.toThrow(/zr summary --remote/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('errors clearly when --remote is passed without remote configuration', async () => {
    const { handleSummary } = await import('../bin/commands/summary.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-summary-no-remote-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    try {
      await expect(handleSummary(dir, ['--remote'])).rejects.toThrow(
        /The remote server URL and API key are missing/
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('summarizes the latest remote run when --remote is passed', async () => {
    const { handleSummary } = await import('../bin/commands/summary.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = makeRemoteWorkspace();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        if (String(url).includes('/api/v1/history')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              generated_at: '2026-02-01T00:00:00.000Z',
              runs: [
                { run_id: 'run-new', run_name: 'New Run', started_at: '2026-02-01T00:00:00.000Z' },
                { run_id: 'run-old', run_name: 'Old Run', started_at: '2026-01-01T00:00:00.000Z' },
              ],
              flaky: [],
              regressions: [],
              slowest: [],
              files: [],
              tests: [],
            }),
          };
        }
        if (String(url).includes('/api/v1/runs/run-new')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              run: {
                id: 'run-new',
                runName: 'New Run',
                projectName: 'Acme Test Suite',
                startedAt: '2026-02-01T00:00:00.000Z',
                endedAt: '2026-02-01T00:01:00.000Z',
                runDurationMs: 60000,
                runTotal: 4,
                runPassed: 4,
                runFailed: 0,
                runSkipped: 0,
                runTimedOut: 0,
                runInterrupted: 0,
              },
              testCases: [],
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    const spy = vi.spyOn(console, 'log');
    try {
      await handleSummary(dir, ['--remote']);
      const out = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(out).toContain('### 📊 Test Run Summary: Acme Test Suite — New Run');
      expect(out).toContain('| PASSED |');
    } finally {
      spy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('supports --server-url/--api-key flags and env vars without a remote config file', async () => {
    const { handleSummary } = await import('../bin/commands/summary.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-summary-flags-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        if (String(url).includes('/api/v1/history')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              generated_at: '2026-02-01T00:00:00.000Z',
              runs: [
                {
                  run_id: 'run-flag',
                  run_name: 'Flag Run',
                  started_at: '2026-02-01T00:00:00.000Z',
                },
              ],
              flaky: [],
              regressions: [],
              slowest: [],
              files: [],
              tests: [],
            }),
          };
        }
        if (String(url).includes('/api/v1/runs/run-flag')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              run: {
                id: 'run-flag',
                runName: 'Flag Run',
                projectName: 'Flag Project',
                executorName: 'Flag Runner',
                executorEmail: 'runner@example.com',
                startedAt: '2026-02-01T00:00:00.000Z',
                endedAt: '2026-02-01T00:00:30.000Z',
                runDurationMs: 30000,
                runTotal: 2,
                runPassed: 2,
                runFailed: 0,
                runSkipped: 0,
                runTimedOut: 0,
                runInterrupted: 0,
              },
              testCases: [],
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    const spy = vi.spyOn(console, 'log');
    try {
      await handleSummary(dir, [
        '--remote',
        '--server-url',
        'https://flag.example.com',
        '--api-key',
        'flag-key',
      ]);
      const flagOut = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(flagOut).toContain('### 📊 Test Run Summary: Flag Project — Flag Run');
      expect(flagOut).toContain('**Executed by:** `Flag Runner`');

      spy.mockClear();
      vi.stubEnv('ZEN_SERVER_URL', 'https://env.example.com');
      vi.stubEnv('ZEN_SERVER_API_KEY', 'env-key');
      await handleSummary(dir, ['--remote']);
      const envOut = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(envOut).toContain('### 📊 Test Run Summary: Flag Project — Flag Run');
    } finally {
      spy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('History Report Remote Without Local Database', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test('builds history.json from remote without a local history.db', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = mkdtempSync(join(tmpdir(), 'zen-report-remote-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({
        outputDir: 'zen-report',
        history: { mode: 'remote', serverUrl: 'https://zen.example.com' },
      })
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          generated_at: '2026-02-01T00:00:00.000Z',
          runs: [],
          flaky: [],
          regressions: [],
          slowest: [],
          files: [],
          tests: [],
        }),
      }))
    );

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await handleHistory(['report', '--remote'], dir);
      expect(existsSync(join(dir, 'zen-report', 'history.json'))).toBe(true);
      expect(logSpy).toHaveBeenCalledWith('✓ Generated "zen-report/history.json" (0 runs).');
    } finally {
      logSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('still requires history.db for local report generation', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-report-local-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    try {
      await expect(handleHistory(['report'], dir)).rejects.toThrow(
        /SQLite history database not found/
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('History Projects Subcommand', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /**
   * Creates a temporary workspace with a remote-mode `.zen-config.json`.
   *
   * @returns {string} Path to the temporary workspace directory.
   */
  function makeRemoteWorkspace() {
    const dir = mkdtempSync(join(tmpdir(), 'zen-history-projects-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({
        outputDir: 'zen-report',
        history: { mode: 'remote', serverUrl: 'https://zen.example.com' },
      })
    );
    return dir;
  }

  test('lists remote projects without a local history.db', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = makeRemoteWorkspace();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        if (String(url).includes('/api/v1/projects')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                {
                  projectId: 'frontend-e2e',
                  projectName: 'Frontend E2E',
                  runCount: 3,
                  lastRunAt: '2026-02-01T00:00:00.000Z',
                  lastRunStatus: 'passed',
                },
              ],
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    const spy = vi.spyOn(console, 'log');
    try {
      await handleHistory(['projects', '--remote'], dir);
      const out = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(out).toContain('frontend-e2e');
      expect(out).toContain('Frontend E2E');
    } finally {
      spy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('errors when local project discovery has no history.db', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-history-projects-local-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    try {
      await expect(handleHistory(['projects'], dir)).rejects.toThrow(
        /SQLite history database not found/
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('Remote Fallback Warning (--remote without credentials)', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test('warns and falls back to local history for runs --remote', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-history-fallback-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    const warnSpy = vi.spyOn(console, 'warn');
    try {
      // No remote config and no local runs: the fallback path reports the missing local history.
      await expect(handleHistory(['runs', '--remote'], dir)).rejects.toThrow(
        /No historic runs found/
      );
      const warned = warnSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(warned).toMatch(/the remote server URL and API key are missing/i);
    } finally {
      warnSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('errors clearly for report --remote without credentials or local DB', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-report-fallback-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    const warnSpy = vi.spyOn(console, 'warn');
    try {
      await expect(handleHistory(['report', '--remote'], dir)).rejects.toThrow(
        /The remote server URL and API key are missing/
      );
      const warned = warnSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(warned).toMatch(/the remote server URL and API key are missing/i);
    } finally {
      warnSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('Remote Runs Without Local Data', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test('serves remote runs via credential flags with no local history.db', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-runs-remote-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        if (String(url).includes('/api/v1/history')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              generated_at: '2026-02-01T00:00:00.000Z',
              runs: [
                {
                  run_id: 'run-1',
                  run_name: 'Nightly',
                  started_at: '2026-02-01T00:00:00.000Z',
                  run_total: 4,
                  run_passed: 4,
                  pass_rate: 100,
                },
              ],
              flaky: [],
              regressions: [],
              slowest: [],
              files: [],
              tests: [],
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    const spy = vi.spyOn(console, 'log');
    try {
      await handleHistory(
        ['runs', '--remote', '--server-url', 'https://zen.example.com', '--api-key', 'test-key'],
        dir
      );
      const out = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(out).toContain('Nightly');
    } finally {
      spy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('Remote Env Filter Flags', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test('parses --execution-env and --test-env into query overrides', async () => {
    const { parseHistoryQueryOptions } = await import('../bin/commands/history.js');

    expect(
      parseHistoryQueryOptions([
        'runs',
        '--remote',
        '--execution-env',
        'ci',
        '--test-env',
        'staging',
      ])
    ).toEqual({
      projectId: undefined,
      windowSize: undefined,
      executionEnvironment: 'ci',
      testEnvironment: 'staging',
    });
  });

  test('forwards env filters to the remote history query', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = mkdtempSync(join(tmpdir(), 'zen-report-env-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({
        outputDir: 'zen-report',
        history: { mode: 'remote', serverUrl: 'https://zen.example.com' },
      })
    );

    let requestedUrl = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        requestedUrl = String(url);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            generated_at: '2026-02-01T00:00:00.000Z',
            runs: [],
            flaky: [],
            regressions: [],
            slowest: [],
            files: [],
            tests: [],
          }),
        };
      })
    );

    try {
      await handleHistory(
        ['report', '--remote', '--execution-env', 'ci', '--test-env', 'staging'],
        dir
      );
      expect(requestedUrl).toContain('executionEnvironment=ci');
      expect(requestedUrl).toContain('testEnvironment=staging');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('Analytics Table Builder', () => {
  /**
   * Imports the shared analytics table builder exported by the history command.
   *
   * @returns {Promise<Function>} The buildAnalyticsTable helper.
   */
  async function loadBuilder() {
    const { buildAnalyticsTable } = await import('../bin/commands/history.js');
    return buildAnalyticsTable;
  }

  test('maps flaky rows to the local column shape', async () => {
    const build = await loadBuilder();
    const table = build(
      'flaky',
      {
        flaky: [
          {
            suite: 'checkout',
            file: 'checkout.spec.ts',
            title: 'charges card',
            project: 'frontend',
            failed_runs: 2,
            passed_runs: 3,
            recovered_by_retry: 1,
            total_runs: 5,
            last_flaky_at: '2026-01-15T00:00:00.000Z',
            last_seen_at: '2026-02-01T00:00:00.000Z',
          },
        ],
      },
      []
    );
    expect(table?.columns).toEqual([
      'suite',
      'file',
      'title',
      'project',
      'failed_runs',
      'passed_runs',
      'recovered_by_retry',
      'total_runs',
      'last_flaky_at',
      'last_seen_at',
    ]);
    expect(table?.rows).toHaveLength(1);
    expect(table?.rows[0]).toMatchObject({ title: 'charges card', failed_runs: 2, passed_runs: 3 });
  });

  test('maps regression rows to the local column shape', async () => {
    const build = await loadBuilder();
    const table = build(
      'regressions',
      {
        regressions: [
          {
            suite: 'auth',
            file: 'auth.spec.ts',
            title: 'logs in',
            project: 'api',
            regressed_in: 'Nightly',
            regressed_at: '2026-02-01T00:00:00.000Z',
            last_status: 'failed',
            last_run_at: '2026-02-01T00:00:00.000Z',
          },
        ],
      },
      []
    );
    expect(table?.columns).toEqual([
      'suite',
      'file',
      'title',
      'project',
      'regressed_in',
      'regressed_at',
      'last_status',
      'last_run_at',
    ]);
    expect(table?.rows[0]).toMatchObject({ title: 'logs in', last_status: 'failed' });
  });

  test('slices slowest rows to the resolved limit', async () => {
    const build = await loadBuilder();
    const slowest = Array.from({ length: 5 }, (_, i) => ({
      suite: 's',
      file: `f${i}.spec.ts`,
      title: `t${i}`,
      project: 'p',
      avg_duration_ms: 1000 - i,
      max_duration_ms: 2000,
      last_duration_ms: 1500,
      last_run_at: '2026-02-01T00:00:00.000Z',
      last_run_status: 'passed',
      runs: 3,
    }));
    const table = build('slow', { slowest }, [], 2);
    expect(table?.rows).toHaveLength(2);
    expect(table?.columns).toContain('avg_duration_ms');
  });

  test('builds a pass-rate trend with deltas', async () => {
    const build = await loadBuilder();
    const runs = [
      {
        run_id: 'r2',
        run_name: 'B',
        started_at: '2026-02-01T00:00:00.000Z',
        run_total: 10,
        run_passed: 8,
        run_flaky: 1,
        run_failed: 1,
      },
      {
        run_id: 'r1',
        run_name: 'A',
        started_at: '2026-01-01T00:00:00.000Z',
        run_total: 10,
        run_passed: 6,
        run_flaky: 0,
        run_failed: 4,
      },
    ];
    const table = build('trends', { runs }, ['trends']);
    expect(table?.columns).toEqual([
      'run_name',
      'started_at',
      'total',
      'passed',
      'failed',
      'pass_rate',
      'delta',
    ]);
    // Sorted by started_at: A first (60%), then B (90%, +30%).
    expect(table?.rows[0]).toMatchObject({ run_name: 'A', pass_rate: 60, delta: '-' });
    expect(table?.rows[1]).toMatchObject({ run_name: 'B', pass_rate: 90, delta: '+30%' });
  });

  test('builds a duration trend with signed deltas', async () => {
    const build = await loadBuilder();
    const runs = [
      {
        run_id: 'r2',
        run_name: 'B',
        started_at: '2026-02-01T00:00:00.000Z',
        run_duration_ms: 5000,
      },
      {
        run_id: 'r1',
        run_name: 'A',
        started_at: '2026-01-01T00:00:00.000Z',
        run_duration_ms: 4000,
      },
    ];
    const table = build('trends', { runs }, ['trends', 'duration']);
    expect(table?.columns).toEqual(['run_name', 'started_at', 'duration_ms', 'delta']);
    expect(table?.rows[0]).toMatchObject({ run_name: 'A', duration_ms: 4000, delta: '-' });
    expect(table?.rows[1]).toMatchObject({
      run_name: 'B',
      duration_ms: 5000,
      delta: expect.stringMatching(/^\+/),
    });
  });

  test('aggregates per-run file rows into a cross-run summary', async () => {
    const build = await loadBuilder();
    const files = [
      {
        run_id: 'r1',
        started_at: '2026-01-01T00:00:00.000Z',
        file: 'a.spec.ts',
        total: 10,
        passed: 8,
        flaky: 1,
        failed: 1,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
      {
        run_id: 'r2',
        started_at: '2026-02-01T00:00:00.000Z',
        file: 'a.spec.ts',
        total: 10,
        passed: 9,
        flaky: 0,
        failed: 1,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
      {
        run_id: 'r1',
        started_at: '2026-01-01T00:00:00.000Z',
        file: 'b.spec.ts',
        total: 5,
        passed: 5,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
    ];
    const table = build('files', { files }, ['files']);
    expect(table?.columns).toEqual([
      'file',
      'runs',
      'total_tests',
      'passed',
      'flaky',
      'failed',
      'timed_out',
      'interrupted',
      'skipped',
      'pass_rate',
    ]);
    // a.spec.ts has more total tests, so it sorts first.
    expect(table?.rows[0]).toMatchObject({
      file: 'a.spec.ts',
      runs: 2,
      total_tests: 20,
      pass_rate: 90,
    });
    expect(table?.rows[1]).toMatchObject({
      file: 'b.spec.ts',
      runs: 1,
      total_tests: 5,
      pass_rate: 100,
    });
  });

  test('applies the --file filter when aggregating files', async () => {
    const build = await loadBuilder();
    const files = [
      {
        run_id: 'r1',
        started_at: '2026-01-01T00:00:00.000Z',
        file: 'a.spec.ts',
        project: 'chromium',
        total: 10,
        passed: 10,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
      {
        run_id: 'r1',
        started_at: '2026-01-01T00:00:00.000Z',
        file: 'b.spec.ts',
        project: 'chromium',
        total: 5,
        passed: 5,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
    ];
    const table = build('files', { files }, ['files', '--file', 'a.spec.ts']);
    expect(table?.rows).toHaveLength(1);
    expect(table?.rows[0]).toMatchObject({ file: 'a.spec.ts' });
  });

  test('aggregates per-run test rows into a cross-run summary', async () => {
    const build = await loadBuilder();
    const tests = [
      {
        run_id: 'r1',
        started_at: '2026-01-01T00:00:00.000Z',
        suite: 'auth',
        file: 'auth.spec.ts',
        title: 'logs in',
        project: 'api',
        total: 2,
        passed: 1,
        flaky: 1,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
        avg_duration_ms: 100,
      },
      {
        run_id: 'r2',
        started_at: '2026-02-01T00:00:00.000Z',
        suite: 'auth',
        file: 'auth.spec.ts',
        title: 'logs in',
        project: 'api',
        total: 2,
        passed: 2,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
        avg_duration_ms: 300,
      },
    ];
    const table = build('tests', { tests }, ['tests']);
    expect(table?.columns).toContain('total_executions');
    expect(table?.rows).toHaveLength(1);
    expect(table?.rows[0]).toMatchObject({ title: 'logs in', runs: 2, total_executions: 4 });
  });

  test('weights cross-run avg duration by non-skipped executions', async () => {
    const build = await loadBuilder();
    const tests = [
      {
        run_id: 'r1',
        started_at: '2026-01-01T00:00:00.000Z',
        suite: 'auth',
        file: 'auth.spec.ts',
        title: 'logs in',
        project: 'api',
        total: 3,
        passed: 2,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 1,
        avg_duration_ms: 100,
      },
      {
        run_id: 'r2',
        started_at: '2026-02-01T00:00:00.000Z',
        suite: 'auth',
        file: 'auth.spec.ts',
        title: 'logs in',
        project: 'api',
        total: 3,
        passed: 3,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
        avg_duration_ms: 200,
      },
    ];
    const table = build('tests', { tests }, ['tests']);
    // r1: 3 total - 1 skipped = 2 executed @ 100ms; r2: 3 executed @ 200ms.
    // Weighted avg = (100 * 2 + 200 * 3) / (2 + 3) = 800 / 5 = 160 (weighting by total would give 150).
    expect(table?.rows[0]).toMatchObject({
      title: 'logs in',
      runs: 2,
      total_executions: 6,
      skipped: 1,
      avg_duration_ms: 160,
    });
  });

  test('returns null for unmapped subcommands', async () => {
    const build = await loadBuilder();
    expect(build('projects', { runs: [] }, [])).toBeNull();
  });
});

test.describe('Remote Analytics Commands', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /**
   * Creates a temporary workspace with a remote-mode `.zen-config.json`.
   *
   * @returns {string} Path to the temporary workspace directory.
   */
  function makeRemoteWorkspace() {
    const dir = mkdtempSync(join(tmpdir(), 'zen-remote-analytics-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({
        outputDir: 'zen-report',
        history: { mode: 'remote', serverUrl: 'https://zen.example.com' },
      })
    );
    return dir;
  }

  test('renders flaky tests from the remote server without a local database', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = makeRemoteWorkspace();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          generated_at: '2026-02-01T00:00:00.000Z',
          runs: [],
          flaky: [
            {
              suite: 'checkout',
              file: 'checkout.spec.ts',
              title: 'charges card',
              project: 'frontend',
              failed_runs: 2,
              passed_runs: 3,
              recovered_by_retry: 1,
              total_runs: 5,
              last_flaky_at: '2026-01-15T00:00:00.000Z',
              last_seen_at: '2026-02-01T00:00:00.000Z',
            },
          ],
          regressions: [],
          slowest: [],
          files: [],
          tests: [],
        }),
      }))
    );

    const spy = vi.spyOn(console, 'log');
    try {
      await handleHistory(['flaky', '--remote'], dir);
      const out = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(out).toContain('charges card');
      expect(out).toContain('checkout.spec.ts');
    } finally {
      spy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('warns and falls back to local history when the server lacks /api/v1/history', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = makeRemoteWorkspace();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }))
    );

    const warnSpy = vi.spyOn(console, 'warn');
    try {
      // No local history exists, so the fall-through surfaces the local "no runs" error.
      await expect(handleHistory(['flaky', '--remote'], dir)).rejects.toThrow(
        /No historic runs found/
      );
      const warned = warnSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(warned).toContain('does not expose /api/v1/history analytics');
    } finally {
      warnSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('warns and falls back to local history on RemoteNetworkError', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = makeRemoteWorkspace();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );

    const warnSpy = vi.spyOn(console, 'warn');
    try {
      await expect(handleHistory(['flaky', '--remote'], dir)).rejects.toThrow(
        /No historic runs found/
      );
      const warned = warnSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(warned).toContain('Failed to fetch remote history analytics (unreachable)');
    } finally {
      warnSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('rethrows RemoteHistoryError on 403 project-scope rejection', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'test-key');
    const dir = makeRemoteWorkspace();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        text: async () => JSON.stringify({ error: 'project forbidden' }),
      }))
    );

    try {
      await expect(handleHistory(['flaky', '--remote'], dir)).rejects.toThrow(
        /Project scope error querying history analytics \(403\)/
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('Local SQLite --project Scoping', () => {
  test('scopes history analytics by project_id in SQLite mode', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zen-sqlite-project-'));
    try {
      const { SqliteHistoryStore } = await import('@zen-reports/zen-runtime');
      const dbPath = join(dir, 'history.db');
      const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
      await store.init();
      await store.saveRun({
        startTime: '2026-11-01T10:00:00.000Z',
        testRunName: 'Alpha Run',
        projectId: 'alpha-id',
        projectName: 'Alpha',
        outputDir: dir,
        summary: {
          startTime: '2026-11-01T10:00:00.000Z',
          endTime: '2026-11-01T10:01:00.000Z',
          duration: 1000,
          total: 1,
          passed: 1,
          flaky: 0,
          failed: 0,
          skipped: 0,
          timedOut: 0,
          interrupted: 0,
          workers: 1,
          numberOfProjects: 1,
        },
        endedAt: '2026-11-01T10:01:00.000Z',
        testCases: [
          {
            title: 'alpha test',
            parent: 'Alpha',
            fileName: 'alpha.spec.ts',
            project: 'chromium',
            status: 'passed',
            duration: 100,
            annotations: [],
            attachments: [],
            steps: [],
            attempts: 1,
          },
        ],
      });
      await store.saveRun({
        startTime: '2026-11-01T11:00:00.000Z',
        testRunName: 'Beta Run',
        projectId: 'beta-id',
        projectName: 'Beta',
        outputDir: dir,
        summary: {
          startTime: '2026-11-01T11:00:00.000Z',
          endTime: '2026-11-01T11:01:00.000Z',
          duration: 1000,
          total: 1,
          passed: 1,
          flaky: 0,
          failed: 0,
          skipped: 0,
          timedOut: 0,
          interrupted: 0,
          workers: 1,
          numberOfProjects: 1,
        },
        endedAt: '2026-11-01T11:01:00.000Z',
        testCases: [
          {
            title: 'beta test',
            parent: 'Beta',
            fileName: 'beta.spec.ts',
            project: 'chromium',
            status: 'passed',
            duration: 100,
            annotations: [],
            attachments: [],
            steps: [],
            attempts: 1,
          },
        ],
      });
      const unbounded = Number.MAX_SAFE_INTEGER;
      // Scope runs and files to a single project in SQLite mode.
      const alphaData = await store.getHistoryData({
        windowSize: unbounded,
        filters: { projectId: 'alpha-id' },
      });
      expect(alphaData.runs).toHaveLength(1);
      expect(alphaData.runs[0].run_name).toBe('Alpha Run');

      const betaData = await store.getHistoryData({
        windowSize: unbounded,
        filters: { projectId: 'beta-id' },
      });
      const betaFiles = betaData.files ?? [];
      expect(betaFiles).toHaveLength(1);
      expect(betaFiles[0].file).toBe('beta.spec.ts');

      // An unscoped query sees runs from both projects.
      const allData = await store.getHistoryData({ windowSize: unbounded });
      expect(allData.runs).toHaveLength(2);

      await store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('Remote browse credential resolution', () => {
  let dir: string;
  let common: typeof import('../bin/commands/common.js');

  beforeEach(async () => {
    common = await import('../bin/commands/common.js');
    dir = mkdtempSync(join(tmpdir(), 'zen-browse-credentials-'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  test('reports both server URL and API key missing when nothing is configured', () => {
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    const result = common.resolveRemoteBrowseCredentials([], dir, 'zen-report');
    expect(result.missing).toEqual(['server URL', 'API key']);
    expect(result.serverUrl).toBeUndefined();
    expect(result.apiKey).toBeUndefined();
  });

  test('names only the API key missing when the server URL resolves from env', () => {
    vi.stubEnv('ZEN_SERVER_URL', 'http://zen.example:3000');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    const result = common.resolveRemoteBrowseCredentials([], dir, 'zen-report');
    expect(result.missing).toEqual(['API key']);
    expect(result.serverUrl).toBe('http://zen.example:3000');
  });

  test('names only the server URL missing when the API key resolves from env', () => {
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'secret-key');
    const result = common.resolveRemoteBrowseCredentials([], dir, 'zen-report');
    expect(result.missing).toEqual(['server URL']);
    expect(result.apiKey).toBe('secret-key');
  });

  test('resolves both from flags and returns no missing values', () => {
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    const args = ['--server-url', 'http://flag:3000', '--api-key', 'flag-key'];
    const result = common.resolveRemoteBrowseCredentials(args, dir, 'zen-report');
    expect(result.missing).toEqual([]);
    expect(result.serverUrl).toBe('http://flag:3000');
    expect(result.apiKey).toBe('flag-key');
    expect(common.resolveRemoteBrowseOnce(args, dir, 'zen-report')).toEqual({
      remoteConfig: {
        mode: 'remote',
        serverUrl: 'http://flag:3000',
        apiKey: 'flag-key',
        projectId: undefined,
      },
      missing: [],
    });
  });

  test('resolveRemoteBrowseOnce returns null remoteConfig when credentials are incomplete', () => {
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'secret-key');
    expect(common.resolveRemoteBrowseOnce([], dir, 'zen-report')).toEqual({
      remoteConfig: null,
      missing: ['server URL'],
    });
  });

  test('reports only API key as missing when .zen-config.json defines serverUrl only', () => {
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({ history: { mode: 'remote', serverUrl: 'http://cfg:3000' } })
    );
    const result = common.resolveRemoteBrowseCredentials([], dir, 'zen-report');
    expect(result.serverUrl).toBe('http://cfg:3000');
    expect(result.missing).toEqual(['API key']);
  });

  test('reports only server URL as missing when .zen-config.json defines apiKey only', () => {
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({ history: { mode: 'remote', apiKey: 'cfg-key' } })
    );
    const result = common.resolveRemoteBrowseCredentials([], dir, 'zen-report');
    expect(result.apiKey).toBe('cfg-key');
    expect(result.missing).toEqual(['server URL']);
  });

  test('combines serverUrl from .zen-config.json with --api-key CLI flag', () => {
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({ history: { mode: 'remote', serverUrl: 'http://cfg:3000' } })
    );
    const result = common.resolveRemoteBrowseOnce(['--api-key', 'flag-key'], dir, 'zen-report');
    expect(result).toEqual({
      remoteConfig: {
        mode: 'remote',
        serverUrl: 'http://cfg:3000',
        apiKey: 'flag-key',
        projectId: undefined,
      },
      missing: [],
    });
  });

  test('missingCredentialsClause handles an empty list defensively', () => {
    expect(common.missingCredentialsClause([])).toBe(
      'the remote credentials could not be resolved'
    );
  });

  test('handleHistory emits a single warning naming the exact missing credential', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    vi.stubEnv('ZEN_REPORT_OUTPUT', 'zen-report');
    vi.stubEnv('ZEN_SERVER_URL', '');
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    writeFileSync(
      join(dir, 'zen-report', '.zen-config.json'),
      JSON.stringify({ history: { mode: 'remote', apiKey: 'cfg-key' } })
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(handleHistory(['projects', '--remote'], dir)).rejects.toThrow(
        /SQLite history database not found/
      );
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toMatch(/the remote server URL is missing/i);
    } finally {
      warnSpy.mockRestore();
    }
  });
});

test('promptProjectSelection returns selected projectId for valid numeric choice, default 1, and invalid fallback', async () => {
  const questionMock = vi
    .fn()
    .mockResolvedValueOnce('2')
    .mockResolvedValueOnce('')
    .mockResolvedValueOnce('99');
  const closeMock = vi.fn();

  vi.doMock('readline/promises', () => ({
    createInterface: () => ({
      question: questionMock,
      close: closeMock,
    }),
  }));

  vi.resetModules();
  const { promptProjectSelection } = await import('../bin/commands/show.js');
  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

  const projects = [
    { projectId: 'proj-1', projectName: 'Project One', runCount: 3 },
    { projectId: 'proj-2', projectName: 'Project Two', runCount: 7 },
  ];

  try {
    expect(await promptProjectSelection(projects)).toBe('proj-2');
    expect(await promptProjectSelection(projects)).toBe('proj-1');
    expect(await promptProjectSelection(projects)).toBe('proj-1');
    expect(closeMock).toHaveBeenCalledTimes(3);
  } finally {
    logSpy.mockRestore();
    vi.doUnmock('readline/promises');
  }
});

test.describe('Local SQLite Legacy Migration', () => {
  test('auto-migrates legacy JSONL runs, skips corrupted lines, and keeps sources', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zen-sqlite-auto-migrate-'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      mkdirSync(join(dir, 'runs'), { recursive: true });
      const jsonlPath = join(dir, 'runs', 'legacy.jsonl');
      const header = {
        run_id: 'r-legacy-1',
        run_name: 'Legacy JSONL Run',
        executor_name: 'dev',
        executor_email: 'dev@example.com',
        git_branch: 'main',
        started_at: '2026-11-01T10:00:00.000Z',
        run_duration_ms: 150,
        run_total: 2,
        run_passed: 1,
        run_flaky: 0,
        run_failed: 1,
        run_skipped: 0,
        run_timed_out: 0,
        run_interrupted: 0,
        file: 'alpha.spec.ts',
        title: 'passes',
        status: 'passed',
      };
      const secondCase = { ...header, file: 'beta.spec.ts', title: 'fails', status: 'failed' };
      writeFileSync(
        jsonlPath,
        [JSON.stringify(header), '{ not valid json', JSON.stringify(secondCase)].join('\n') + '\n'
      );

      const { SqliteHistoryStore } = await import('@zen-reports/zen-runtime');
      const store = new SqliteHistoryStore({ dbPath: join(dir, 'history.db'), autoMigrate: true });
      await store.init();

      // The corrupted line is skipped with a warning instead of failing the migration.
      expect(
        warnSpy.mock.calls.some((call) => String(call[0]).includes('Corrupted JSON line'))
      ).toBe(true);

      // The valid run was migrated into SQLite and is queryable.
      const unbounded = Number.MAX_SAFE_INTEGER;
      const data = await store.getHistoryData({ windowSize: unbounded });
      expect(data.runs.some((run) => run.run_name === 'Legacy JSONL Run')).toBe(true);

      // Auto-migrate never deletes the legacy source files.
      expect(existsSync(jsonlPath)).toBe(true);

      await store.close();
    } finally {
      warnSpy.mockRestore();
      logSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('upgrades a pre-existing history database via schema migrations', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zen-sqlite-schema-migration-'));
    try {
      const { DatabaseSync } = await import('node:sqlite');
      const dbPath = join(dir, 'history.db');
      const legacy = new DatabaseSync(dbPath);
      legacy.exec(`
        CREATE TABLE history_runs (run_id TEXT PRIMARY KEY, run_name TEXT NOT NULL);
        CREATE TABLE history_test_cases (run_id TEXT NOT NULL, file TEXT, title TEXT, status TEXT);
        CREATE TABLE history_attachments (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL);
      `);
      legacy.close();

      const { SqliteHistoryStore } = await import('@zen-reports/zen-runtime');
      const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
      await store.init();
      await store.close();

      const verify = new DatabaseSync(dbPath);
      const runCols = (
        verify.prepare('PRAGMA table_info(history_runs)').all() as { name: string }[]
      ).map((c) => c.name);
      expect(runCols).toContain('execution_environment');
      expect(runCols).toContain('test_environment');
      expect(runCols).toContain('project_id');
      expect(runCols).toContain('run_flaky');
      const metaTables = verify
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'history_meta'")
        .all();
      expect(metaTables).toHaveLength(1);
      verify.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('Local Analytics & Remote Isolation Coverage', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test('errors on an empty workspace instead of creating a database', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-empty-workspace-'));
    try {
      await expect(handleHistory(['runs'], dir)).rejects.toThrow(/No historic runs found/);
      expect(existsSync(join(dir, 'zen-report', 'history.db'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('filters file analytics rows by --project-name', async () => {
    const { buildAnalyticsTable } = await import('../bin/commands/history.js');
    const files = [
      {
        file: 'alpha.spec.ts',
        run_id: 'r1',
        project: 'frontend',
        total: 2,
        passed: 2,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
      {
        file: 'beta.spec.ts',
        run_id: 'r2',
        project: 'api',
        total: 3,
        passed: 1,
        flaky: 0,
        failed: 2,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
    ];
    const filtered = buildAnalyticsTable('files', { files }, ['--project-name', 'frontend']);
    expect(filtered?.rows).toHaveLength(1);
    expect(filtered?.rows[0]).toMatchObject({ file: 'alpha.spec.ts', total_tests: 2 });
  });

  test('runs --remote never opens or creates the local SQLite store', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-remote-isolation-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        if (String(url).includes('/api/v1/history')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              generated_at: '2026-02-01T00:00:00.000Z',
              runs: [
                {
                  run_id: 'run-1',
                  run_name: 'Nightly',
                  started_at: '2026-02-01T00:00:00.000Z',
                  run_total: 4,
                  run_passed: 4,
                  pass_rate: 100,
                },
              ],
              flaky: [],
              regressions: [],
              slowest: [],
              files: [],
              tests: [],
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );
    try {
      await handleHistory(
        ['runs', '--remote', '--server-url', 'https://zen.example.com', '--api-key', 'test-key'],
        dir
      );
      // Opening the local store (autoMigrate) would create history.db; the remote path must not.
      expect(existsSync(join(dir, 'zen-report', 'history.db'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('sets non-zero exitCode for unknown or removed subcommands (e.g. history query)', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-unknown-sub-'));
    const prevExitCode = process.exitCode;
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      process.exitCode = undefined;
      await handleHistory(['query', 'SELECT 1'], dir);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = prevExitCode;
      logSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('serves local analytics subcommands against a real SQLite store and honors --window-size', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const { SqliteHistoryStore } = await import('@zen-reports/zen-runtime');
    const dir = mkdtempSync(join(tmpdir(), 'zen-local-e2e-'));
    const outputDir = join(dir, 'zen-report');
    mkdirSync(outputDir, { recursive: true });
    const dbPath = join(outputDir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    const outputLines: string[] = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      outputLines.push(args.map(String).join(' '));
    });

    try {
      await store.init();
      await store.saveRun({
        startTime: '2026-11-01T10:00:00.000Z',
        testRunName: 'Run One',
        projectId: 'proj',
        projectName: 'Proj',
        outputDir,
        summary: {
          total: 2,
          passed: 2,
          failed: 0,
          skipped: 0,
          timedOut: 0,
          startTime: '2026-11-01T10:00:00.000Z',
          endTime: '2026-11-01T10:01:00.000Z',
          duration: 60000,
          numberOfProjects: 1,
        },
        endedAt: '2026-11-01T10:01:00.000Z',
        testCases: [
          {
            title: 'regressing test',
            parent: 'Suite',
            describePath: ['Suite'],
            project: 'chromium',
            fileName: 'auth.spec.ts',
            status: 'passed',
            duration: 500,
            attempts: 1,
          },
          {
            title: 'slow test',
            parent: 'Suite',
            describePath: ['Suite'],
            project: 'chromium',
            fileName: 'perf.spec.ts',
            status: 'passed',
            duration: 2000,
            attempts: 1,
          },
        ],
      });

      await store.saveRun({
        startTime: '2026-11-02T10:00:00.000Z',
        testRunName: 'Run Two',
        projectId: 'proj',
        projectName: 'Proj',
        outputDir,
        summary: {
          total: 2,
          passed: 1,
          failed: 1,
          skipped: 0,
          timedOut: 0,
          startTime: '2026-11-02T10:00:00.000Z',
          endTime: '2026-11-02T10:01:00.000Z',
          duration: 30000,
          numberOfProjects: 1,
        },
        endedAt: '2026-11-02T10:01:00.000Z',
        testCases: [
          {
            title: 'regressing test',
            parent: 'Suite',
            describePath: ['Suite'],
            project: 'chromium',
            fileName: 'auth.spec.ts',
            status: 'failed',
            duration: 600,
            attempts: 1,
          },
          {
            title: 'slow test',
            parent: 'Suite',
            describePath: ['Suite'],
            project: 'chromium',
            fileName: 'perf.spec.ts',
            status: 'skipped',
            duration: 0,
            attempts: 1,
          },
        ],
      });
      await store.close();

      /**
       * Runs `handleHistory` against the fixture workspace and returns captured stdout.
       *
       * @param args - Subcommand arguments passed to `handleHistory`.
       * @returns Captured console output.
       */
      const runSub = async (args: string[]) => {
        outputLines.length = 0;
        await handleHistory(args, dir);
        return outputLines.join('\n');
      };

      const runsOut = await runSub(['runs', '--all']);
      expect(runsOut).toContain('Run One');
      expect(runsOut).toContain('Run Two');

      const windowedOut = await runSub(['runs', '--window-size', '1', '--all']);
      expect(windowedOut).toContain('Run Two');
      expect(windowedOut).not.toContain('Run One');

      expect(await runSub(['flaky', '--all'])).toContain('regressing test');
      expect(await runSub(['regressions', '--all'])).toContain('regressing test');

      const slowOut = await runSub(['slow', '--limit', '5']);
      expect(slowOut).toContain('slow test');
      expect(slowOut).toMatch(/\b2s\b/);

      expect(await runSub(['trends', 'passrate', '--all'])).toContain('Run Two');
      expect(await runSub(['trends', 'duration', '--all'])).toContain('Run Two');

      const filesOut = await runSub(['files', '--all']);
      expect(filesOut).toContain('auth.spec.ts');
      expect(filesOut).toContain('perf.spec.ts');

      const testsOut = await runSub(['tests', '--all']);
      expect(testsOut).toContain('regressing test');
      expect(testsOut).toContain('slow test');

      const reportOut = await runSub(['report']);
      expect(reportOut).toContain('✓ Generated "zen-report/history.json" (2 runs).');
    } finally {
      await store.close();
      logSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('validates trend metric, warns on missing remote fields, and rejects non-TTY upload', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-remote-guards-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => ({
        ok: true,
        status: 200,
        json: async () => ({
          schemaVersion: 1,
          windowSize: 50,
          runs: [],
          flaky: [],
          regressions: [],
          slowest: [],
          files: String(url).includes('sections=files')
            ? [
                {
                  file: '/tests/a.spec.ts',
                  total: 2,
                  passed: 2,
                  flaky: 0,
                  failed: 0,
                  timed_out: 0,
                  interrupted: 0,
                  skipped: 0,
                },
              ]
            : [],
        }),
      }))
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const originalIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
    try {
      await expect(
        handleHistory(
          [
            'trends',
            'bogus',
            '--remote',
            '--server-url',
            'https://zen.example.com',
            '--api-key',
            'k',
          ],
          dir
        )
      ).rejects.toThrow(/Unknown trend metric "bogus"/);

      await handleHistory(
        ['tests', '--remote', '--server-url', 'https://zen.example.com', '--api-key', 'k'],
        dir
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('did not include per-test history')
      );

      warnSpy.mockClear();
      await expect(
        handleHistory(
          [
            'files',
            '--remote',
            '--run-id',
            'run-1',
            '--project-name',
            'chromium',
            '--server-url',
            'https://zen.example.com',
            '--api-key',
            'k',
          ],
          dir
        )
      ).rejects.toThrow(/No historic runs found/);
      const warnings = warnSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(warnings).toContain('Invalid history response');
      expect(warnings).toContain('files[0].run_id');

      await expect(
        handleHistory(['upload', '--server-url', 'https://zen.example.com', '--api-key', 'k'], dir)
      ).rejects.toThrow(/requires a TTY/);
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: originalIsTTY, configurable: true });
      warnSpy.mockRestore();
      logSpy.mockRestore();
      vi.unstubAllGlobals();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('validates --limit strictly, rejects --remote on local-only commands, and falls back on runs transport error', async () => {
    const { handleHistory } = await import('../bin/commands/history.js');
    const { resolveSlowLimit } = await import('../bin/commands/history/analyticsTables.js');
    const dir = mkdtempSync(join(tmpdir(), 'zen-lower-priority-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const bad of ['0', '-1', 'abc', '2abc']) {
        await expect(handleHistory(['runs', '--limit', bad], dir)).rejects.toThrow(
          /Invalid value for --limit/
        );
        await expect(handleHistory(['slow', '--limit', bad], dir)).rejects.toThrow(
          /Invalid value for --limit/
        );
      }
      await expect(handleHistory(['runs', '--limit'], dir)).rejects.toThrow(
        /Missing value for --limit/
      );
      expect(() => resolveSlowLimit(['slow', '0'])).toThrow(/Invalid value for --limit/);
      expect(resolveSlowLimit(['slow', '5'])).toBe(5);
      expect(resolveSlowLimit(['slow'])).toBe(10);

      await expect(handleHistory(['clean', '--remote'], dir)).rejects.toThrow(
        /does not support "--remote"/
      );
      await expect(handleHistory(['vacuum', '--remote'], dir)).rejects.toThrow(
        /does not support "--remote"/
      );
      await expect(handleHistory(['migrate', '--remote'], dir)).rejects.toThrow(
        /does not support "--remote"/
      );

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('fetch failed');
        })
      );
      await expect(
        handleHistory(
          ['runs', '--remote', '--server-url', 'https://zen.example.com', '--api-key', 'k'],
          dir
        )
      ).rejects.toThrow(/No historic runs found/);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to fetch remote history runs (unreachable)')
      );

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
          text: async () => JSON.stringify({ error: 'project forbidden' }),
        }))
      );
      await expect(
        handleHistory(
          ['runs', '--remote', '--server-url', 'https://zen.example.com', '--api-key', 'k'],
          dir
        )
      ).rejects.toThrow(/Project scope error/);
    } finally {
      warnSpy.mockRestore();
      vi.unstubAllGlobals();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('skips value-flag arguments in extractPositionalArgs, warns on missing test row fields, and forwards sections', async () => {
    const { handleHistory, extractPositionalArgs } = await import('../bin/commands/history.js');
    const { resolveSlowLimit, warnMissingRemoteFilterFields } =
      await import('../bin/commands/history/analyticsTables.js');
    const { parseNonNegativeInt, parsePositiveLimit } =
      await import('../bin/commands/history/args.js');
    const { handleSummary } = await import('../bin/commands/summary.js');

    // Value flags must not leak into positional trend metric or slow limit parsing.
    expect(
      extractPositionalArgs([
        '--remote',
        '--api-key',
        'super-secret',
        '--server-url',
        'https://zen.example.com',
        '--project',
        '123',
        '--project-id',
        'pid',
        '--execution-env',
        'ci',
        '--test-env',
        'staging',
        'duration',
      ])
    ).toEqual(['duration']);
    expect(resolveSlowLimit(['slow', '--project', '123'])).toBe(10);
    expect(() => parsePositiveLimit('--all', '--limit')).toThrow(/Missing value for --limit/);
    expect(() => parsePositiveLimit('-1', '--limit')).toThrow(/Invalid value for --limit/);
    expect(parseNonNegativeInt('0', '--limit')).toBe(0);
    expect(() => parseNonNegativeInt('2abc', '--limit')).toThrow(/Invalid value for --limit/);

    const dir = mkdtempSync(join(tmpdir(), 'zen-review-fixes-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    const capturedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        capturedUrls.push(String(url));
        if (String(url).includes('/api/v1/projects')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                {
                  projectId: 'p1',
                  projectName: 'P1',
                  runCount: 2,
                  lastRunAt: '2026-01-01T00:00:00.000Z',
                  lastRunStatus: 'passed',
                },
                {
                  projectId: 'p2',
                  projectName: 'P2',
                  runCount: 1,
                  lastRunAt: '2026-01-02T00:00:00.000Z',
                  lastRunStatus: 'failed',
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            schemaVersion: 1,
            windowSize: 50,
            runs: [],
            flaky: [],
            regressions: [],
            slowest: [],
            files: [],
            tests: [],
          }),
        };
      })
    );
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const prevExit = process.exitCode;
    try {
      await handleHistory(
        [
          'trends',
          '--remote',
          '--api-key',
          'super-secret',
          '--server-url',
          'https://zen.example.com',
          '--project',
          'p1',
        ],
        dir
      );
      expect(capturedUrls.some((u) => u.includes('sections=runs'))).toBe(true);

      await handleHistory(
        [
          'projects',
          '--remote',
          '--limit',
          '1',
          '--server-url',
          'https://zen.example.com',
          '--api-key',
          'k',
        ],
        dir
      );
      const projOut = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(projOut).toContain('Showing 1-1 of 2 projects');

      await expect(handleSummary(dir, ['--limit', '2abc'])).rejects.toThrow(
        /Invalid value for --limit/
      );

      process.exitCode = 0;
      await handleHistory(
        [
          'health',
          '--timeout',
          '5abc',
          '--server-url',
          'https://zen.example.com',
          '--api-key',
          'k',
        ],
        dir
      );
      expect(process.exitCode).toBe(1);
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('Invalid value for --timeout'));

      process.exitCode = 0;
      await handleHistory(
        ['health', '--timeout', '301', '--server-url', 'https://zen.example.com', '--api-key', 'k'],
        dir
      );
      expect(process.exitCode).toBe(1);
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('300 seconds or less'));

      const warnings: string[] = [];
      warnMissingRemoteFilterFields(
        'tests',
        [{ file: 'a.spec.ts', title: 't1', total: 1 }],
        ['--run-id', 'r1', '--project-name', 'chromium'],
        (msg) => warnings.push(msg)
      );
      expect(warnings.some((w) => w.includes('test history rows do not include "run_id"'))).toBe(
        true
      );
      expect(warnings.some((w) => w.includes('test history rows do not include "project"'))).toBe(
        true
      );

      // Non-table subcommands and unknown subcommands must not fail on --limit first.
      process.exitCode = 0;
      await handleHistory(['bogus', '--limit', '0'], dir);
      expect(process.exitCode).toBe(1);
      await expect(handleHistory(['upload', '--limit', '0'], dir)).rejects.toThrow(
        /requires a TTY/
      );

      // --all and --limit are mutually exclusive on table-producing history commands.
      await expect(handleHistory(['flaky', '--all', '--limit', '2'], dir)).rejects.toThrow(
        /"--all" and "--limit" are mutually exclusive/
      );
      await expect(handleHistory(['projects', '--all', '--limit', '1'], dir)).rejects.toThrow(
        /"--all" and "--limit" are mutually exclusive/
      );

      // history clean rejects --keep 0, conflicting target selectors, and conflicting vacuum flags.
      await expect(handleHistory(['clean', '--keep', '0', '--dry-run'], dir)).rejects.toThrow(
        /Invalid value for --keep: "0"\. Expected a positive integer/
      );
      await expect(
        handleHistory(['clean', '--keep', '5', '--recent', '2', '--dry-run'], dir)
      ).rejects.toThrow(/"--recent" and "--keep" are mutually exclusive/);
      await expect(
        handleHistory(['clean', '--all', '--keep', '5', '--dry-run'], dir)
      ).rejects.toThrow(/"--all" and "--keep" are mutually exclusive/);
      await expect(
        handleHistory(['clean', '--keep', '5', '--vacuum', '--no-vacuum', '--dry-run'], dir)
      ).rejects.toThrow(/"--vacuum" and "--no-vacuum" are mutually exclusive/);

      // Positional slow limit is validated before invoking remote fetch.
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      await expect(
        handleHistory(
          ['slow', '0', '--remote', '--server-url', 'https://zen.example.com', '--api-key', 'k'],
          dir
        )
      ).rejects.toThrow(/Invalid value for --limit/);
      expect(fetchSpy).not.toHaveBeenCalled();

      // X-Zen-Truncated header surfaces a warning through the CLI remote path.
      warnSpy.mockClear();
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                windowSize: 50,
                runs: [],
                flaky: [],
                regressions: [],
                slowest: [],
                files: [
                  {
                    run_id: 'r1',
                    started_at: '2026-01-01T00:00:00.000Z',
                    file: 'a.spec.ts',
                    project: 'chromium',
                    total: 1,
                    passed: 1,
                    flaky: 0,
                    failed: 0,
                    timed_out: 0,
                    interrupted: 0,
                    skipped: 0,
                  },
                ],
              }),
              {
                status: 200,
                headers: {
                  'Content-Type': 'application/json',
                  'X-Zen-Truncated': 'files',
                },
              }
            )
        )
      );
      await handleHistory(
        ['files', '--remote', '--server-url', 'https://zen.example.com', '--api-key', 'k'],
        dir
      );
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('truncated (files)'));
    } finally {
      process.exitCode = prevExit;
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
      vi.unstubAllGlobals();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('history clean --run-name targeting', () => {
  test('deletes by unique run name and rejects ambiguous names in non-TTY mode', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zen-clean-run-name-'));
    mkdirSync(join(dir, 'zen-report'), { recursive: true });
    const dbPath = join(dir, 'zen-report', 'history.db');
    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();

    const baseRun = {
      startTime: '2026-12-01T10:00:00.000Z',
      testRunName: 'Duplicate Run',
      projectId: 'seed-project',
      projectName: 'Seed Project',
      outputDir: join(dir, 'zen-report'),
      summary: {
        startTime: '2026-12-01T10:00:00.000Z',
        endTime: '2026-12-01T10:01:00.000Z',
        duration: 1000,
        total: 1,
        passed: 1,
        flaky: 0,
        failed: 0,
        skipped: 0,
        timedOut: 0,
        interrupted: 0,
        workers: 1,
        numberOfProjects: 1,
      },
      endedAt: '2026-12-01T10:01:00.000Z',
      testCases: [
        {
          title: 'seeded test',
          parent: 'Seed Project',
          fileName: 'seed.spec.ts',
          project: 'chromium',
          status: 'passed' as const,
          duration: 100,
          annotations: [],
          attachments: [],
          steps: [],
          attempts: 1,
        },
      ],
    };
    await store.saveRun(baseRun);
    await store.saveRun({
      ...baseRun,
      startTime: '2026-12-01T11:00:00.000Z',
      endedAt: '2026-12-01T11:01:00.000Z',
    });
    await store.saveRun({
      ...baseRun,
      testRunName: 'Unique Run',
      startTime: '2026-12-01T12:00:00.000Z',
      endedAt: '2026-12-01T12:01:00.000Z',
    });
    await store.close();

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const originalIsTTY = process.stdin.isTTY;
    const prevExit = process.exitCode;
    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
    try {
      // Two runs share "Duplicate Run": clean must refuse and point at --run-id.
      await handleHistory(['clean', '--run-name', 'Duplicate Run', '--dry-run'], dir);
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('Ambiguous target'));
      expect(process.exitCode).toBe(1);

      process.exitCode = 0;
      // A unique name previews exactly one run in dry-run mode.
      await handleHistory(['clean', '--run-name', 'Unique Run', '--dry-run'], dir);
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Targeted 1 run(s)'));
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('[Dry Run] No data or files were deleted.')
      );

      // --yes skips the confirmation prompt and deletes only the unique run.
      await handleHistory(['clean', '--run-name', 'Unique Run', '--yes'], dir);
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Successfully deleted 1 run(s)'));

      const verify = new SqliteHistoryStore({ dbPath, autoMigrate: false });
      try {
        const remaining = await verify.listRuns();
        expect(remaining.length).toBe(2);
        expect(remaining.every((r) => r.run_name === 'Duplicate Run')).toBe(true);
      } finally {
        await verify.close();
      }
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: originalIsTTY, configurable: true });
      process.exitCode = prevExit;
      logSpy.mockRestore();
      errSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('ZEN_REPORT_OUTPUT overrides the CLI report directory', () => {
  test('history clean reads the database from the custom output directory', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zen-report-output-env-'));
    mkdirSync(join(dir, 'custom-out'), { recursive: true });
    const dbPath = join(dir, 'custom-out', 'history.db');
    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();
    await store.saveRun({
      startTime: '2026-12-01T10:00:00.000Z',
      testRunName: 'Env Dir Run',
      projectId: 'seed-project',
      projectName: 'Seed Project',
      outputDir: join(dir, 'custom-out'),
      summary: {
        startTime: '2026-12-01T10:00:00.000Z',
        endTime: '2026-12-01T10:01:00.000Z',
        duration: 1000,
        total: 1,
        passed: 1,
        flaky: 0,
        failed: 0,
        skipped: 0,
        timedOut: 0,
        interrupted: 0,
        workers: 1,
        numberOfProjects: 1,
      },
      endedAt: '2026-12-01T10:01:00.000Z',
      testCases: [
        {
          title: 'seeded test',
          parent: 'Seed Project',
          fileName: 'seed.spec.ts',
          project: 'chromium',
          status: 'passed' as const,
          duration: 100,
          annotations: [],
          attachments: [],
          steps: [],
          attempts: 1,
        },
      ],
    });
    await store.close();

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      vi.stubEnv('ZEN_REPORT_OUTPUT', 'custom-out');
      await handleHistory(['clean', '--all', '--dry-run'], dir);
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Targeted 1 run(s)'));
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('[Dry Run] No data or files were deleted.')
      );

      // Without the override, the default zen-report directory has no database.
      vi.unstubAllEnvs();
      await expect(handleHistory(['clean', '--all', '--dry-run'], dir)).rejects.toThrow(
        /SQLite history database not found/
      );
    } finally {
      logSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
