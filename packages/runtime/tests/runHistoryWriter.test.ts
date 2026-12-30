import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteHistoryStore } from '../src/history/sqlite/SqliteHistoryStore.js';
import {
  writeRunHistory,
  PENDING_RUNS_DIRNAME,
  resolveHistoryDbPath,
} from '../src/runHistoryWriter';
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

/**
 * Seeds a valid legacy JSONL run file under `<outputDir>/runs/legacy.jsonl`.
 * @param outputDir - Report output directory whose `runs/` subdirectory receives the file.
 * @returns The seeded legacy run id and the absolute path of the JSONL source file.
 */
function seedLegacyRun(outputDir: string): { runId: string; filePath: string } {
  const runId = 'r-legacy-1';
  const runsDir = path.join(outputDir, 'runs');
  fs.mkdirSync(runsDir, { recursive: true });
  const filePath = path.join(runsDir, 'legacy.jsonl');
  fs.writeFileSync(
    filePath,
    JSON.stringify({
      run_id: runId,
      run_name: 'Legacy JSONL Run',
      started_at: '2026-11-01T10:00:00.000Z',
      run_duration_ms: 150,
      file: 'alpha.spec.ts',
      title: 'passes',
      status: 'passed',
    }) + '\n'
  );
  return { runId, filePath };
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
  const envKey = 'ZEN_PROJECT_ID';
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

  test('falls back to ZEN_PROJECT_ID when the config omits projectId', async () => {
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

test.describe('writeRunHistory local storage options', () => {
  test('honors dbFilename and prunes to maxRuns through the public API', async () => {
    const outputDir = makeTempDir('writer-options-');

    for (let i = 1; i <= 3; i++) {
      await writeRunHistory(
        makeOptions({
          outputDir,
          historyConfig: { mode: 'local', dbFilename: 'custom-history.db' },
          maxRuns: 2,
          startTime: `2026-12-0${i}T10:00:00.000Z`,
          endedAt: `2026-12-0${i}T10:01:00.000Z`,
          testRunName: `Run #${i}`,
        })
      );
    }

    const customDb = path.join(outputDir, 'custom-history.db');
    expect(fs.existsSync(customDb)).toBe(true);
    expect(fs.existsSync(path.join(outputDir, 'history.db'))).toBe(false);

    const store = new SqliteHistoryStore({ dbPath: customDb });
    try {
      const history = await store.getHistoryData();
      expect(history.runs).toHaveLength(2);
      const runNames = history.runs.map((r) => r.run_name);
      expect(runNames).toContain('Run #3');
      expect(runNames).not.toContain('Run #1');
    } finally {
      await store.close();
    }
  });
});

test.describe('writeRunHistory remote attachment notices', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  test('remote success prints and returns merged attachment notices', async () => {
    const outputDir = makeTempDir('writer-remote-ok-');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, runName: 'Run #1' }), { status: 201 })
    );

    const options = makeOptions({
      outputDir,
      systemNotices: ['pre-existing'],
      testCases: [
        {
          title: 'has missing file',
          parent: 'Suite',
          project: 'chromium',
          fileName: 'a.spec.ts',
          status: 'passed',
          duration: 10,
          attachments: [
            {
              name: 'missing.png',
              contentType: 'image/png',
              path: path.join(outputDir, 'nope.png'),
            },
          ],
        },
      ],
      historyConfig: {
        mode: 'remote',
        serverUrl: 'https://api.example.test',
        projectId: 'proj-1',
      },
    });

    const notices = await writeRunHistory(options);

    expect(notices).toEqual([
      'pre-existing',
      'warning:Skipped 1 attachment during remote upload: missing.png (file not found on disk, test "has missing file").',
    ]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Skipped 1 attachment'));
  });

  test('remote fallback salvages attachment notices into SQLite without double-aggregating raw system_notices', async () => {
    const outputDir = makeTempDir('writer-remote-fallback-');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'boom' }), { status: 500 })
    );

    const options = makeOptions({
      outputDir,
      testCases: [
        {
          title: 'has missing file',
          parent: 'Suite',
          project: 'chromium',
          fileName: 'a.spec.ts',
          status: 'passed',
          duration: 10,
          attachments: [
            {
              name: 'missing.png',
              contentType: 'image/png',
              path: path.join(outputDir, 'nope.png'),
            },
          ],
        },
      ],
      historyConfig: {
        mode: 'remote',
        serverUrl: 'https://api.example.test',
        projectId: 'proj-1',
        fallbackToLocal: true,
      },
    });

    const notices = await writeRunHistory(options);
    expect(notices?.some((n) => n.includes('Skipped 1 attachment'))).toBe(true);

    const store = new SqliteHistoryStore({ dbPath: path.join(outputDir, 'history.db') });
    try {
      const runs = await store.listRuns();
      const runId = runs[0].run_id;
      const rawNotices = await store.getRawSystemNotices(runId);
      expect(rawNotices).toEqual([
        'warning:Remote history ingestion server unreachable or rejected upload. Execution history was preserved in local SQLite storage.',
      ]);
      const report = await store.getRunReport(runId);
      expect(report?.testRun.attachmentNotices).toHaveLength(1);
      expect(report?.testRun.systemNotices).toEqual([
        'warning:Remote history ingestion server unreachable or rejected upload. Execution history was preserved in local SQLite storage.',
        'warning:Skipped 1 attachment during remote upload: missing.png (file not found on disk, test "has missing file").',
      ]);
    } finally {
      await store.close();
    }
  });

  test('fallbackToLocal: false still prints salvaged attachment notices when ingest fails', async () => {
    const outputDir = makeTempDir('writer-remote-no-fallback-');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'boom' }), { status: 500 })
    );

    const options = makeOptions({
      outputDir,
      testCases: [
        {
          title: 'has missing file',
          parent: 'Suite',
          project: 'chromium',
          fileName: 'a.spec.ts',
          status: 'passed',
          duration: 10,
          attachments: [
            {
              name: 'missing.png',
              contentType: 'image/png',
              path: path.join(outputDir, 'nope.png'),
            },
          ],
        },
      ],
      historyConfig: {
        mode: 'remote',
        serverUrl: 'https://api.example.test',
        projectId: 'proj-1',
        fallbackToLocal: false,
      },
    });

    const result = await writeRunHistory(options);
    expect(result).toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Skipped 1 attachment'));
    expect(process.exitCode).toBe(1);
  });
});

test.describe('writeRunHistory remote fallback skips legacy JSONL auto-migration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('fallback write persists only the current run and leaves runs/*.jsonl untouched', async () => {
    const outputDir = makeTempDir('writer-remote-fallback-jsonl-');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'boom' }), { status: 500 })
    );

    // Seed a valid legacy JSONL run that auto-migration would import.
    const { runId: legacyRunId, filePath: legacyFile } = seedLegacyRun(outputDir);

    const options = makeOptions({
      outputDir,
      historyConfig: {
        mode: 'remote',
        serverUrl: 'https://api.example.test',
        projectId: 'proj-1',
        fallbackToLocal: true,
      },
    });

    await writeRunHistory(options);

    const store = new SqliteHistoryStore({
      dbPath: path.join(outputDir, 'history.db'),
      autoMigrate: false,
    });
    try {
      const runs = await store.listRuns();
      expect(runs.map((r) => r.run_name)).toEqual(['Unit Tests Run #1']);
      expect(runs.some((r) => r.run_id === legacyRunId)).toBe(false);
    } finally {
      await store.close();
    }

    // The legacy source file is preserved on disk, un-imported.
    expect(fs.existsSync(legacyFile)).toBe(true);
  });
});

test.describe('writeRunHistory legacy JSONL auto-migration gating', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('local-mode write still auto-imports adjacent legacy runs/*.jsonl', async () => {
    const outputDir = makeTempDir('writer-local-jsonl-');
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { runId: legacyRunId } = seedLegacyRun(outputDir);

    const options = makeOptions({ outputDir, historyConfig: { mode: 'local' } });
    await writeRunHistory(options);

    const store = new SqliteHistoryStore({
      dbPath: path.join(outputDir, 'history.db'),
      autoMigrate: false,
    });
    try {
      const runs = await store.listRuns();
      expect(runs.map((r) => r.run_name).sort()).toEqual(['Legacy JSONL Run', 'Unit Tests Run #1']);
      expect(runs.some((r) => r.run_id === legacyRunId)).toBe(true);
    } finally {
      await store.close();
    }
  });

  test('rehydrated remote pending run is saved without importing adjacent legacy JSONL', async () => {
    const outputDir = makeTempDir('writer-remote-pending-jsonl-');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'boom' }), { status: 500 })
    );

    // Seed a valid legacy JSONL run that auto-migration would import.
    const { runId: legacyRunId } = seedLegacyRun(outputDir);

    // Seed a pending sidecar payload whose historyConfig is remote mode.
    const pending = makeOptions({
      startTime: '2026-12-01T09:00:00.000Z',
      testRunName: 'Pending Remote Run',
      rawTestRunName: 'Pending Remote Run #{N}',
      historyConfig: {
        mode: 'remote',
        serverUrl: 'https://api.example.test',
        projectId: 'proj-1',
        fallbackToLocal: true,
      },
    });
    const pendingDir = path.join(outputDir, PENDING_RUNS_DIRNAME);
    fs.mkdirSync(pendingDir, { recursive: true });
    const pendingFile = path.join(
      pendingDir,
      `${buildRunId(pending.startTime, pending.testRunName, null)}.json`
    );
    fs.writeFileSync(pendingFile, JSON.stringify(pending, null, 2));

    // Current run's remote ingest fails -> local fallback; rehydration of the
    // remote pending payload must not import legacy JSONL either.
    const options = makeOptions({
      outputDir,
      historyConfig: {
        mode: 'remote',
        serverUrl: 'https://api.example.test',
        projectId: 'proj-1',
        fallbackToLocal: true,
      },
    });
    await writeRunHistory(options);

    const store = new SqliteHistoryStore({
      dbPath: path.join(outputDir, 'history.db'),
      autoMigrate: false,
    });
    try {
      const runs = await store.listRuns();
      expect(runs.map((r) => r.run_name).sort()).toEqual([
        'Pending Remote Run',
        'Unit Tests Run #1',
      ]);
      expect(runs.some((r) => r.run_id === legacyRunId)).toBe(false);
    } finally {
      await store.close();
    }
    expect(fs.existsSync(pendingFile)).toBe(false);
  });
});

test.describe('resolveHistoryDbPath', () => {
  test('defaults to history.db inside the output directory', () => {
    expect(resolveHistoryDbPath('/project', '/project/zen-report', {})).toBe(
      path.join('/project/zen-report', 'history.db')
    );
  });

  test('uses dbFilename resolved inside the output directory', () => {
    expect(
      resolveHistoryDbPath('/project', '/project/zen-report', { dbFilename: 'custom.db' })
    ).toBe(path.join('/project/zen-report', 'custom.db'));
  });

  test('strips traversal and absolute prefixes from dbFilename', () => {
    expect(
      resolveHistoryDbPath('/project', '/project/zen-report', { dbFilename: '../evil/name.db' })
    ).toBe(path.join('/project/zen-report', 'name.db'));
    expect(
      resolveHistoryDbPath('/project', '/project/zen-report', { dbFilename: '/abs/path/x.db' })
    ).toBe(path.join('/project/zen-report', 'x.db'));
  });

  test('honors the deprecated dbPath, resolved against cwd', () => {
    expect(
      resolveHistoryDbPath('/project', '/project/zen-report', { dbPath: '/elsewhere/store.db' })
    ).toBe('/elsewhere/store.db');
    expect(
      resolveHistoryDbPath('/project', '/project/zen-report', { dbPath: 'rel/store.db' })
    ).toBe(path.resolve('/project', 'rel/store.db'));
  });

  test('prefers dbFilename over the deprecated dbPath', () => {
    expect(
      resolveHistoryDbPath('/project', '/project/zen-report', {
        dbFilename: 'custom.db',
        dbPath: '/elsewhere/store.db',
      })
    ).toBe(path.join('/project/zen-report', 'custom.db'));
  });

  test('ignores an empty dbFilename and falls back to dbPath or the default', () => {
    expect(resolveHistoryDbPath('/project', '/project/zen-report', { dbFilename: '' })).toBe(
      path.join('/project/zen-report', 'history.db')
    );
    expect(
      resolveHistoryDbPath('/project', '/project/zen-report', {
        dbFilename: '',
        dbPath: '/elsewhere/store.db',
      })
    ).toBe('/elsewhere/store.db');
  });
});
