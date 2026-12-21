/**
 * Generates the server-mode e2e fixtures for this directory:
 * - `history.db` — a two-run SQLite history (one older run plus the latest
 *   fixture run in `report.json`).
 * - `history.json` — the `HistoryData` snapshot derived from that database via
 *   `SqliteHistoryStore.getHistoryData()`, so both files always stay in sync.
 *
 * Run from anywhere with: `node packages/ui/e2e/fixtures/fixture-report-server/generate-history-db.mjs`
 *
 * Requires a built `@zen-reports/zen-runtime` (run `npm run build` from the repo
 * root first, since the script imports the package's `dist/` output).
 * @returns {Promise<void>} No return value; rewrites the fixture files in place.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { SqliteHistoryStore } = await import('@zen-reports/zen-runtime');

const fixtureDir = dirname(fileURLToPath(import.meta.url));
const dbPath = resolve(fixtureDir, 'history.db');

/**
 * Flattens nested suites into a flat list of test cases.
 *
 * @param suites - Suite tree from a report's `testRun.suites` array.
 * @returns Flat array of test case objects.
 */
function flattenCases(suites) {
  const cases = [];
  /**
   * Walks a suite list, collecting cases and recursing into sub-suites.
   *
   * @param list - Suite list to walk (may be undefined).
   * @returns {void} No return value.
   */
  const walk = (list) => {
    for (const suite of list ?? []) {
      for (const tc of suite.cases ?? []) cases.push(tc);
      if (suite.subSuites) walk(suite.subSuites);
    }
  };
  walk(suites);
  return cases;
}

// Remove previously generated artifacts (including WAL sidecars) for a clean rebuild.
for (const suffix of ['', '-wal', '-shm']) {
  rmSync(`${dbPath}${suffix}`, { force: true });
}

const store = new SqliteHistoryStore({ dbPath, autoMigrate: false, maxRuns: 0 });

const latest = JSON.parse(readFileSync(resolve(fixtureDir, 'report.json'), 'utf8'));

// A previous execution where the currently skipped test still passed and the
// assertion failure already existed — gives the history table real deltas.
const older = {
  testRun: {
    summary: {
      total: 3,
      passed: 2,
      failed: 1,
      skipped: 0,
      timedOut: 0,
      interrupted: 0,
      startTime: '2025-01-01T09:00:00.000Z',
      endTime: '2025-01-01T09:00:05.200Z',
      duration: 5200,
      numberOfProjects: 1,
    },
    projectName: 'ui-e2e',
    testRunName: 'UI E2E Older Run',
    runner: 'playwright',
    suites: [
      {
        title: 'Demo Suite',
        cases: [
          {
            title: 'passes correctly',
            parent: 'Demo Suite',
            project: 'chromium',
            fileName: 'demo.spec.ts',
            status: 'passed',
            duration: 1100,
          },
          {
            title: 'is skipped by tag',
            parent: 'Demo Suite',
            project: 'chromium',
            fileName: 'demo.spec.ts',
            status: 'passed',
            duration: 900,
          },
          {
            title: 'fails with assertion error',
            parent: 'Demo Suite',
            project: 'chromium',
            fileName: 'demo.spec.ts',
            status: 'failed',
            duration: 2100,
            stdout: ['step one finished'],
            stderr: ['warning: flaky network'],
            errors: [
              {
                name: 'AssertionError',
                message: 'Expected 1 but received 2',
                stack: 'AssertionError: Expected 1 but received 2\n    at demo.spec.ts:10:5',
                location: { file: 'demo.spec.ts', line: 10, column: 5 },
                snippet: 'expect(received).toBe(1);',
                cause: null,
              },
            ],
          },
        ],
      },
    ],
  },
};
// Drift guard: the older run must describe the same cases (file + title,
// in order) as the latest fixture report, so cross-run history analytics
// can correlate them. Fail loudly if report.json changes without an update
// to the literal above.
const olderKeys = flattenCases(older.testRun.suites).map((c) => `${c.fileName}::${c.title}`);
const latestKeys = flattenCases(latest.testRun.suites).map((c) => `${c.fileName}::${c.title}`);
if (olderKeys.some((key, i) => key !== latestKeys[i])) {
  throw new Error(
    'older fixture run has drifted from report.json — update generate-history-db.mjs'
  );
}

/**
 * Maps a report payload to `saveRun` options.
 *
 * @param report - Report-shaped object with a `testRun` member.
 * @param extra - Additional saveRun options to merge in.
 * @returns Options object for `SqliteHistoryStore.saveRun`.
 */
function saveOptions(report, extra = {}) {
  return {
    startTime: report.testRun.summary.startTime,
    testRunName: report.testRun.testRunName,
    projectName: report.testRun.projectName,
    runner: report.testRun.runner ?? 'playwright',
    summary: report.testRun.summary,
    endedAt: report.testRun.summary.endTime,
    testCases: flattenCases(report.testRun.suites),
    outputDir: fixtureDir,
    ...extra,
  };
}

const olderRunId = await store.saveRun(saveOptions(older));
const latestRunId = await store.saveRun(
  saveOptions(latest, { configWarnings: latest.testRun.configWarnings })
);

const history = await store.getHistoryData();
writeFileSync(resolve(fixtureDir, 'history.json'), `${JSON.stringify(history, null, 2)}\n`);
await store.close();

console.log(`older run id:  ${olderRunId}`);
console.log(`latest run id: ${latestRunId}`);
