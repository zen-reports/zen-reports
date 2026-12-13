import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {
  HistoryData,
  HistoryFilterOptions,
  HistoryRun,
  ResultSummary,
  TestCase,
} from '@zen-reports/zen-core';
import { RemoteHistoryStore } from '../src/history/RemoteHistoryStore.js';
import { SqliteHistoryStore } from '../src/history/SqliteHistoryStore.js';
import {
  buildFilesSummarySql,
  buildTestsSummarySql,
  historyScopeClause,
  RUNS_SQL,
  scopeHistorySql,
} from '../bin/commands/common.js';
import { parseHistoryQueryOptions } from '../bin/commands/history.js';

interface FixtureRunSpec {
  runId: string;
  runName: string;
  projectId: string;
  projectName: string;
  executionEnvironment: string;
  testEnvironment: string;
  startedAt: string;
}

const FIXTURE_RUNS: FixtureRunSpec[] = [
  {
    runId: 'run-alpha-ci-staging',
    runName: 'Alpha CI Staging',
    projectId: 'alpha',
    projectName: 'Alpha App',
    executionEnvironment: 'ci',
    testEnvironment: 'staging',
    startedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    runId: 'run-alpha-local-dev',
    runName: 'Alpha Local Dev',
    projectId: 'alpha',
    projectName: 'Alpha App',
    executionEnvironment: 'local',
    testEnvironment: 'dev',
    startedAt: '2026-11-02T10:00:00.000Z',
  },
  {
    runId: 'run-beta-ci-prod',
    runName: 'Beta CI Prod',
    projectId: 'beta',
    projectName: 'Beta App',
    executionEnvironment: 'ci',
    testEnvironment: 'prod',
    startedAt: '2026-11-03T10:00:00.000Z',
  },
  {
    runId: 'run-beta-local-staging',
    runName: 'Beta Local Staging',
    projectId: 'beta',
    projectName: 'Beta App',
    executionEnvironment: 'local',
    testEnvironment: 'staging',
    startedAt: '2026-11-04T10:00:00.000Z',
  },
];

const tempDirs: string[] = [];

/**
 * Creates a temporary directory registered for cleanup after the test suite completes.
 *
 * @param prefix - Directory name prefix.
 * @returns Absolute path to the temporary directory.
 */
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Builds a minimal `ResultSummary` fixture for a given start timestamp.
 *
 * @param startedAt - ISO-8601 start timestamp for the run.
 * @returns Result summary fixture.
 */
function createSummary(startedAt: string): ResultSummary {
  return {
    total: 1,
    passed: 1,
    failed: 0,
    skipped: 0,
    timedOut: 0,
    startTime: startedAt,
    endTime: startedAt,
    duration: 1000,
    numberOfProjects: 1,
    workers: 1,
  };
}

/**
 * Builds a minimal `TestCase` fixture for contract tests.
 *
 * @returns Test case fixture.
 */
function createTestCase(): TestCase {
  return {
    title: 'renders dashboard',
    parent: 'DashboardSuite',
    project: 'chromium',
    fileName: 'dashboard.spec.ts',
    status: 'passed',
    duration: 250,
    attempts: 1,
    describePath: ['DashboardSuite'],
  };
}

/**
 * Seeds `FIXTURE_RUNS` into a `SqliteHistoryStore` instance.
 *
 * @param sqliteStore - Target SQLite history store.
 * @param outputDir - Output directory passed in `WriteRunHistoryOptions`.
 * @returns {Promise<void>}
 */
async function seedSqliteRuns(sqliteStore: SqliteHistoryStore, outputDir: string): Promise<void> {
  for (const run of FIXTURE_RUNS) {
    await sqliteStore.saveRun({
      outputDir,
      summary: createSummary(run.startedAt),
      testCases: [createTestCase()],
      startTime: run.startedAt,
      endedAt: run.startedAt,
      testRunName: run.runName,
      projectId: run.projectId,
      projectName: run.projectName,
      executionEnvironment: run.executionEnvironment,
      testEnvironment: run.testEnvironment,
    });
  }
}

/**
 * Creates a mocked `fetch` implementation serving `/api/v1/history` over `FIXTURE_RUNS`.
 *
 * @returns Mocked fetch function.
 */
function createMockHistoryFetch(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    if (!url.pathname.endsWith('/api/v1/history')) {
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    }

    const projectId = url.searchParams.get('projectId') ?? undefined;
    const executionEnvironment = url.searchParams.get('executionEnvironment') ?? undefined;
    const testEnvironment = url.searchParams.get('testEnvironment') ?? undefined;

    const matchingRuns: HistoryRun[] = FIXTURE_RUNS.filter(
      (r) =>
        (!projectId || r.projectId === projectId) &&
        (!executionEnvironment || r.executionEnvironment === executionEnvironment) &&
        (!testEnvironment || r.testEnvironment === testEnvironment)
    ).map((r) => ({
      run_id: r.runId,
      run_name: r.runName,
      started_at: r.startedAt,
      run_duration_ms: 1000,
      run_total: 1,
      run_passed: 1,
      run_failed: 0,
      run_skipped: 0,
      run_timed_out: 0,
      run_interrupted: 0,
      pass_rate: 100,
      execution_environment: r.executionEnvironment,
      test_environment: r.testEnvironment,
    }));

    const payload: HistoryData = {
      generated_at: '2026-11-04T10:00:00.000Z',
      runs: matchingRuns,
      flaky: [],
      regressions: [],
      slowest: [],
    };
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

beforeEach(() => {
  vi.stubEnv('ZEN_PROJECT_ID', '');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test.describe('Cross-store HistoryFilterOptions contract', () => {
  const filterCases: Array<{
    name: string;
    filter: string | HistoryFilterOptions | undefined;
    expectedRunNames: string[];
  }> = [
    {
      name: 'unscoped (undefined)',
      filter: undefined,
      expectedRunNames: [
        'Beta Local Staging',
        'Beta CI Prod',
        'Alpha Local Dev',
        'Alpha CI Staging',
      ],
    },
    {
      name: 'legacy string projectId',
      filter: 'alpha',
      expectedRunNames: ['Alpha Local Dev', 'Alpha CI Staging'],
    },
    {
      name: 'object projectId',
      filter: { projectId: 'beta' },
      expectedRunNames: ['Beta Local Staging', 'Beta CI Prod'],
    },
    {
      name: 'executionEnvironment only',
      filter: { executionEnvironment: 'ci' },
      expectedRunNames: ['Beta CI Prod', 'Alpha CI Staging'],
    },
    {
      name: 'testEnvironment only',
      filter: { testEnvironment: 'staging' },
      expectedRunNames: ['Beta Local Staging', 'Alpha CI Staging'],
    },
    {
      name: 'combined projectId + executionEnvironment + testEnvironment',
      filter: {
        projectId: 'alpha',
        executionEnvironment: 'ci',
        testEnvironment: 'staging',
      },
      expectedRunNames: ['Alpha CI Staging'],
    },
  ];

  for (const tc of filterCases) {
    test(`SqliteHistoryStore and RemoteHistoryStore agree on ${tc.name}`, async () => {
      const tempDir = makeTempDir('history-contract-');
      const dbPath = path.join(tempDir, 'history.db');
      const sqliteStore = new SqliteHistoryStore({ dbPath });
      vi.stubGlobal('fetch', createMockHistoryFetch());
      const remoteStore = new RemoteHistoryStore({
        mode: 'remote',
        serverUrl: 'https://zen.example.test',
        apiKey: 'test-key',
      });

      try {
        await seedSqliteRuns(sqliteStore, tempDir);

        const sqliteData = await sqliteStore.getHistoryData(50, tc.filter);
        const remoteData = await remoteStore.getHistoryData(50, tc.filter);

        const sqliteNames = sqliteData.runs.map((r) => r.run_name).sort();
        const remoteNames = remoteData.runs.map((r) => r.run_name).sort();
        const expectedSorted = [...tc.expectedRunNames].sort();

        expect(sqliteNames).toEqual(expectedSorted);
        expect(remoteNames).toEqual(expectedSorted);
      } finally {
        await sqliteStore.close();
        await remoteStore.close();
      }
    });
  }

  test('RemoteHistoryStore falls back to configured projectId while SqliteHistoryStore remains unscoped', async () => {
    const tempDir = makeTempDir('history-contract-default-');
    const dbPath = path.join(tempDir, 'history.db');
    const sqliteStore = new SqliteHistoryStore({ dbPath });
    vi.stubGlobal('fetch', createMockHistoryFetch());
    const remoteStore = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://zen.example.test',
      apiKey: 'test-key',
      projectId: 'alpha',
    });

    try {
      await seedSqliteRuns(sqliteStore, tempDir);

      const sqliteData = await sqliteStore.getHistoryData(50);
      const remoteData = await remoteStore.getHistoryData(50);

      expect(sqliteData.runs.map((r) => r.run_name).sort()).toEqual(
        FIXTURE_RUNS.map((r) => r.runName).sort()
      );
      expect(remoteData.runs.map((r) => r.run_name).sort()).toEqual([
        'Alpha CI Staging',
        'Alpha Local Dev',
      ]);
    } finally {
      await sqliteStore.close();
      await remoteStore.close();
    }
  });
});

test.describe('CLI query parsing and DuckDB SQL scoping contract', () => {
  test('parseHistoryQueryOptions feeds scopeHistorySql, buildFilesSummarySql, and buildTestsSummarySql', () => {
    const { projectId, windowSize, executionEnvironment, testEnvironment } =
      parseHistoryQueryOptions([
        'flaky',
        '--project',
        'alpha',
        '--execution-env',
        'ci',
        '--test-env',
        'staging',
        '--window-size',
        '20',
      ]);

    expect(windowSize).toBe(20);
    const scope = { projectId, executionEnvironment, testEnvironment };

    const clause = historyScopeClause(scope);
    expect(clause.clauses).toEqual([
      'project_id = ?',
      'execution_environment = ?',
      'test_environment = ?',
    ]);
    expect(clause.params).toEqual(['alpha', 'ci', 'staging']);

    const scopedRuns = scopeHistorySql(RUNS_SQL, scope);
    expect(scopedRuns.sql).toContain(
      'FROM (SELECT * FROM history_src WHERE project_id = ? AND execution_environment = ? AND test_environment = ?) AS history_src'
    );
    expect(scopedRuns.params).toEqual(['alpha', 'ci', 'staging']);

    const filesQuery = buildFilesSummarySql({ ...scope, file: 'auth.spec.ts' });
    expect(filesQuery.sql).toContain(
      'AND project_id = ? AND execution_environment = ? AND test_environment = ? AND file = ?'
    );
    expect(filesQuery.params).toEqual(['alpha', 'ci', 'staging', 'auth.spec.ts']);

    const testsQuery = buildTestsSummarySql({ ...scope, projectName: 'chromium' });
    expect(testsQuery.sql).toContain(
      'AND project_id = ? AND execution_environment = ? AND test_environment = ? AND project = ?'
    );
    expect(testsQuery.params).toEqual(['alpha', 'ci', 'staging', 'chromium']);
  });
});
