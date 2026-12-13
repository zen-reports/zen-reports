import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { expect, test, vi } from 'vitest';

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
      '> 💡 Configure the "testEnvironment" option in your reporter configuration (or set the ZEN_REPORTER_ENV environment variable) to provide a Test Environment value.'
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
});

test.describe('History Files/Tests Summary SQL Builders', () => {
  test('buildFilesSummarySql keeps flaky-inclusive pass rate and supports filters', async () => {
    const { buildFilesSummarySql } = await import('../bin/commands/common.js');

    const base = buildFilesSummarySql();
    expect(base.params).toEqual([]);
    expect(base.sql).toContain(
      "round(100.0 * count(*) FILTER (status = 'passed') / nullif(count(*), 0), 1) AS pass_rate"
    );
    expect(base.sql).toContain('GROUP BY file ORDER BY total_tests DESC');
    expect(base.sql).not.toContain('project = ?');

    const filtered = buildFilesSummarySql({
      project: 'chromium',
      file: 'a.spec.js',
      runId: 'run-1',
    });
    expect(filtered.sql).toContain(
      "WHERE file IS NOT NULL AND file != '' AND project = ? AND file = ? AND run_id = ?"
    );
    expect(filtered.params).toEqual(['chromium', 'a.spec.js', 'run-1']);
  });

  test('buildTestsSummarySql excludes skipped tests from average duration and supports filters', async () => {
    const { buildTestsSummarySql } = await import('../bin/commands/common.js');

    const base = buildTestsSummarySql();
    expect(base.params).toEqual([]);
    expect(base.sql).toContain(
      "round(avg(duration_ms) FILTER (status != 'skipped'), 1) AS avg_duration_ms"
    );
    expect(base.sql).toContain(
      "round(100.0 * count(*) FILTER (status = 'passed') / nullif(count(*), 0), 1) AS pass_rate"
    );
    expect(base.sql).toContain(
      'GROUP BY suite, file, title, project ORDER BY total_executions DESC'
    );

    const filtered = buildTestsSummarySql({ project: 'chromium' });
    expect(filtered.sql).toContain("WHERE title IS NOT NULL AND title != '' AND project = ?");
    expect(filtered.params).toEqual(['chromium']);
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

test.describe('Remote History Query Flag Parser', () => {
  test('returns undefined overrides when no flags are passed', async () => {
    const { parseRemoteQueryOptions } = await import('../bin/commands/history.js');

    expect(parseRemoteQueryOptions(['runs', '--remote'])).toEqual({
      projectId: undefined,
      windowSize: undefined,
    });
  });

  test('parses --project and --window-size into query overrides', async () => {
    const { parseRemoteQueryOptions } = await import('../bin/commands/history.js');

    expect(
      parseRemoteQueryOptions([
        'report',
        '--remote',
        '--project',
        'frontend-e2e',
        '--window-size',
        '25',
      ])
    ).toEqual({ projectId: 'frontend-e2e', windowSize: 25 });
  });

  test('rejects a non-positive or non-numeric window size', async () => {
    const { parseRemoteQueryOptions } = await import('../bin/commands/history.js');

    expect(() => parseRemoteQueryOptions(['runs', '--window-size', '0'])).toThrow(
      /Invalid value for --window-size/
    );
    expect(() => parseRemoteQueryOptions(['runs', '--window-size', 'abc'])).toThrow(
      /Invalid value for --window-size/
    );
  });

  test('throws when a flag is missing its value', async () => {
    const { parseRemoteQueryOptions } = await import('../bin/commands/history.js');

    expect(() => parseRemoteQueryOptions(['runs', '--project'])).toThrow(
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
    try {
      await expect(handleSummary(dir, ['--remote'])).rejects.toThrow(
        /remote history configuration or API key is missing/i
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

    try {
      await handleHistory(['report', '--remote'], dir);
      expect(existsSync(join(dir, 'zen-report', 'history.json'))).toBe(true);
    } finally {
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
