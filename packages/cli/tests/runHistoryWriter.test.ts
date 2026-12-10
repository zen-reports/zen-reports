import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteHistoryStore } from '../src/history/SqliteHistoryStore';
import { writeRunHistory, PENDING_RUNS_DIRNAME } from '../src/runHistoryWriter';
import { buildRunId } from '../src/runHistory';
import type { ResultSummary, TestCase } from '@zen-reports/zen-core';
import type { WriteRunHistoryOptions } from '../src/runHistoryWriter';

const tempDirs: string[] = [];

/**
 * Creates a unique temporary directory, registered for cleanup in afterAll.
 * @param prefix - Prefix appended to the generated temporary directory name
 * @returns {string} The path of the newly created temporary directory
 */
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Builds a minimal valid run payload for history writes.
 * @param overrides - Partial payload fields to override.
 * @returns {WriteRunHistoryOptions} Complete run payload options.
 */
function makeOptions(overrides: Partial<WriteRunHistoryOptions> = {}): WriteRunHistoryOptions {
  const startTime = overrides.startTime ?? '2026-12-01T10:00:00.000Z';
  const summary: ResultSummary = {
    total: 1,
    passed: 1,
    failed: 0,
    skipped: 0,
    timedOut: 0,
    startTime,
    endTime: '2026-12-01T10:01:00.000Z',
    duration: 60000,
    numberOfProjects: 1,
    workers: 2,
  };
  const testCases: TestCase[] = [
    {
      title: 'should pass',
      parent: 'FixtureSuite',
      project: 'chromium',
      fileName: 'fixture.spec.ts',
      status: 'passed',
      duration: 100,
      attempts: 1,
      describePath: ['FixtureSuite'],
    },
  ];
  return {
    startTime,
    testRunName: 'Unit Tests Run #1',
    rawTestRunName: 'Unit Tests Run #{N}',
    executorName: 'tester',
    executorEmail: 'tester@example.com',
    projectName: 'vitest',
    outputDir: '',
    summary,
    endedAt: '2026-12-01T10:01:00.000Z',
    testCases,
    ...overrides,
  };
}

test.describe('writeRunHistory persistence fallback', () => {
  test('failed local write preserves run in pending-runs sidecar and adds a system notice', async () => {
    const outputDir = makeTempDir('writer-out-');
    // Point the database at a path nested inside a regular file so every save
    // attempt fails deterministically (no real lock required).
    const blocker = path.join(outputDir, 'blocker');
    fs.writeFileSync(blocker, 'not a directory');

    const options = makeOptions({
      outputDir,
      historyConfig: { dbPath: path.join(blocker, 'history.db') },
    });

    const notices = await writeRunHistory(options);

    expect(notices).toBeDefined();
    expect(notices!.length).toBe(1);
    expect(notices![0]).toContain('pending-runs sidecar');

    const pendingDir = path.join(outputDir, PENDING_RUNS_DIRNAME);
    const expectedFile = `${buildRunId(options.startTime, options.testRunName, null)}.json`;
    expect(fs.existsSync(path.join(pendingDir, expectedFile))).toBe(true);

    const payload = JSON.parse(
      fs.readFileSync(path.join(pendingDir, expectedFile), 'utf8')
    ) as WriteRunHistoryOptions;
    expect(payload.testRunName).toBe(options.testRunName);
    expect(payload.summary.startTime).toBe(options.startTime);
  });

  test('successful write re-hydrates pending runs and removes the sidecar files', async () => {
    const outputDir = makeTempDir('writer-out-');

    // Seed a pending run that a previous failed write preserved.
    const pending = makeOptions({
      startTime: '2026-12-01T09:00:00.000Z',
      testRunName: 'Unit Tests Run #10',
      rawTestRunName: 'Unit Tests Run #{N}',
    });
    const pendingDir = path.join(outputDir, PENDING_RUNS_DIRNAME);
    fs.mkdirSync(pendingDir, { recursive: true });
    const pendingFile = path.join(
      pendingDir,
      `${buildRunId(pending.startTime, pending.testRunName, null)}.json`
    );
    fs.writeFileSync(pendingFile, JSON.stringify(pending, null, 2));

    const options = makeOptions({
      outputDir,
      testRunName: 'Unit Tests Run #11',
      startTime: '2026-12-01T10:00:00.000Z',
    });

    const notices = await writeRunHistory(options);

    expect(notices).toBeDefined();
    const expectedRunId = buildRunId(pending.startTime, pending.testRunName, null);
    expect(notices!).toContain(
      `Rehydrated pending run "${pending.testRunName}" (run ID: ${expectedRunId}) into execution history.`
    );
    expect(fs.existsSync(pendingFile)).toBe(false);

    const store = new SqliteHistoryStore({ dbPath: path.join(outputDir, 'history.db') });
    try {
      const data = await store.getHistoryData();
      const names = data.runs.map((r) => r.run_name);
      expect(names).toContain('Unit Tests Run #10');
      expect(names).toContain('Unit Tests Run #11');
    } finally {
      await store.close();
    }
  });

  test('successful write passes through existing system notices unchanged', async () => {
    const outputDir = makeTempDir('writer-out-');
    const options = makeOptions({
      outputDir,
      systemNotices: ['pre-existing notice'],
    });

    const notices = await writeRunHistory(options);

    expect(notices).toEqual(['pre-existing notice']);
  });
});

test.describe('writeRunHistory project id resolution', () => {
  const envKey = 'ZEN_REPORTER_PROJECT_ID';
  let savedEnvId: string | undefined;

  beforeEach(() => {
    savedEnvId = process.env[envKey];
    delete process.env[envKey];
  });

  afterEach(() => {
    if (savedEnvId === undefined) delete process.env[envKey];
    else process.env[envKey] = savedEnvId;
  });

  /**
   * Reads the distinct project ids recorded in a history database.
   * @param dbPath - Path to the SQLite history database.
   * @returns {Promise<string[]>} The project ids present in history_runs.
   */
  async function readProjectIds(dbPath: string): Promise<string[]> {
    const store = new SqliteHistoryStore({ dbPath });
    try {
      const projects = await store.getProjects();
      return projects.map((project) => project.projectId);
    } finally {
      await store.close();
    }
  }

  test('groups local runs by the configured projectId rather than the project name', async () => {
    const outputDir = makeTempDir('writer-project-');

    await writeRunHistory(
      makeOptions({
        outputDir,
        projectName: 'vitest',
        historyConfig: { mode: 'local', projectId: 'stable-team-id' },
      })
    );

    // A rename of the package or directory must not split history in two.
    expect(await readProjectIds(path.join(outputDir, 'history.db'))).toEqual(['stable-team-id']);
  });

  test('falls back to ZEN_REPORTER_PROJECT_ID when the config omits projectId', async () => {
    const outputDir = makeTempDir('writer-project-env-');
    process.env[envKey] = 'env-project-id';

    await writeRunHistory(makeOptions({ outputDir, projectName: 'vitest' }));

    expect(await readProjectIds(path.join(outputDir, 'history.db'))).toEqual(['env-project-id']);
  });

  test('keeps grouping by project name when no stable id is configured', async () => {
    const outputDir = makeTempDir('writer-project-default-');

    await writeRunHistory(makeOptions({ outputDir, projectName: 'vitest' }));

    expect(await readProjectIds(path.join(outputDir, 'history.db'))).toEqual(['vitest']);
  });
});
