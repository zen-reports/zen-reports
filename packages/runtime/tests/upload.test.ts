import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadLocalRunsToRemote } from '../src/history/upload.js';
import { SqliteHistoryStore } from '../src/history/sqlite/SqliteHistoryStore.js';

const mockSqliteStore = {
  init: vi.fn(),
  listRuns: vi.fn(),
  getRunReport: vi.fn(),
  getRawSystemNotices: vi.fn(),
  cleanHistory: vi.fn(),
  close: vi.fn(),
};

const mockRemoteStore = {
  init: vi.fn(),
  saveRun: vi.fn(),
  close: vi.fn(),
};

vi.mock('../src/history/sqlite/SqliteHistoryStore.js', () => ({
  SqliteHistoryStore: vi.fn(function () {
    return mockSqliteStore;
  }),
}));

vi.mock('../src/history/RemoteHistoryStore.js', () => ({
  RemoteHistoryStore: vi.fn(function () {
    return mockRemoteStore;
  }),
}));

describe('uploadLocalRunsToRemote', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSqliteStore.init.mockResolvedValue(undefined);
    mockSqliteStore.close.mockResolvedValue(undefined);
    mockSqliteStore.cleanHistory.mockResolvedValue(undefined);
    mockSqliteStore.getRawSystemNotices.mockResolvedValue(undefined);
    mockRemoteStore.init.mockResolvedValue(undefined);
    mockRemoteStore.close.mockResolvedValue(undefined);
    mockRemoteStore.saveRun.mockResolvedValue(undefined);
  });

  /**
   * Creates a minimal ResultSummary for upload tests.
   *
   * @param total - Total number of tests.
   * @returns Summary object.
   */
  function createSummary(total: number) {
    return {
      total,
      passed: total,
      failed: 0,
      skipped: 0,
      flaky: 0,
      timedOut: 0,
      interrupted: 0,
      duration: total * 10,
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T00:00:01.000Z',
    };
  }

  it('uploads runs in chronological order and deletes local runs when deleteAfterUpload is true', async () => {
    mockSqliteStore.listRuns.mockResolvedValue([
      { run_id: 'run-2', started_at: '2026-01-02T00:00:00.000Z' },
      { run_id: 'run-1', started_at: '2026-01-01T00:00:00.000Z' },
    ]);

    mockSqliteStore.getRunReport.mockImplementation(async (runId: string) => ({
      testRun: {
        testRunName: `Name ${runId}`,
        projectName: 'Zen',
        runner: 'vitest',
        summary: { ...createSummary(1), testEnvironment: 'staging' },
        suites: [
          {
            title: 'Suite',
            cases: [
              {
                title: 'test 1',
                parent: 'Suite',
                project: 'default',
                fileName: 'a.spec.ts',
                status: 'passed',
                duration: 10,
                attempts: 1,
              },
            ],
          },
        ],
      },
    }));

    const result = await uploadLocalRunsToRemote({
      dbPath: '/tmp/history.db',
      outputDir: '/tmp/out',
      remoteConfig: { mode: 'remote', serverUrl: 'http://localhost:4000' },
      runIds: ['run-2', 'run-1'],
      deleteAfterUpload: true,
    });

    expect(result.uploadedRunIds).toEqual(['run-1', 'run-2']);
    expect(result.failedRuns).toEqual([]);
    expect(mockRemoteStore.saveRun).toHaveBeenCalledTimes(2);
    expect(mockRemoteStore.saveRun.mock.calls[0][0].testRunName).toBe('Name run-1');
    expect(mockRemoteStore.saveRun.mock.calls[0][0].runner).toBe('vitest');
    expect(mockRemoteStore.saveRun.mock.calls[0][0].testEnvironment).toBe('staging');
    expect(mockRemoteStore.saveRun.mock.calls[1][0].testRunName).toBe('Name run-2');
    expect(mockSqliteStore.cleanHistory).toHaveBeenCalledWith({ runId: 'run-1' });
    expect(mockSqliteStore.cleanHistory).toHaveBeenCalledWith({ runId: 'run-2' });
    expect(mockRemoteStore.close).toHaveBeenCalledTimes(1);
    expect(mockSqliteStore.close).toHaveBeenCalledTimes(1);
  });

  it('records missing runs and saveRun errors in failedRuns without aborting', async () => {
    mockSqliteStore.listRuns.mockResolvedValue([
      { run_id: 'run-missing', started_at: '2026-01-01T00:00:00.000Z' },
      { run_id: 'run-error', started_at: '2026-01-02T00:00:00.000Z' },
    ]);

    mockSqliteStore.getRunReport.mockImplementation(async (runId: string) => {
      if (runId === 'run-missing') return null;
      return {
        testRun: {
          testRunName: '',
          projectName: '',
          summary: createSummary(0),
          suites: [],
        },
      };
    });

    mockRemoteStore.saveRun.mockRejectedValue(new Error('network error'));

    const result = await uploadLocalRunsToRemote({
      dbPath: '/tmp/history.db',
      outputDir: '/tmp/out',
      remoteConfig: { mode: 'remote', serverUrl: 'http://localhost:4000' },
      runIds: ['run-missing', 'run-error'],
    });

    expect(result.uploadedRunIds).toEqual([]);
    expect(result.failedRuns).toEqual([
      { runId: 'run-missing', error: 'Run not found in local SQLite database.' },
      { runId: 'run-error', error: 'network error' },
    ]);
    expect(mockSqliteStore.cleanHistory).not.toHaveBeenCalled();
  });

  it('forwards raw system_notices rather than derived testRun.systemNotices', async () => {
    mockSqliteStore.listRuns.mockResolvedValue([
      { run_id: 'run-1', started_at: '2026-01-01T00:00:00.000Z' },
    ]);
    mockSqliteStore.getRunReport.mockResolvedValue({
      testRun: {
        testRunName: 'Run 1',
        projectName: 'Zen',
        summary: createSummary(1),
        suites: [],
        configWarnings: ['config warn'],
        systemNotices: [
          'raw notice',
          'warning:Skipped 1 attachment during remote upload: a.png (file not found on disk).',
        ],
      },
    });
    mockSqliteStore.getRawSystemNotices.mockResolvedValue(['raw notice']);

    await uploadLocalRunsToRemote({
      dbPath: '/tmp/history.db',
      outputDir: '/tmp/out',
      remoteConfig: { mode: 'remote', serverUrl: 'http://localhost:4000' },
      runIds: ['run-1'],
    });

    expect(mockSqliteStore.getRawSystemNotices).toHaveBeenCalledWith('run-1');
    expect(mockRemoteStore.saveRun.mock.calls[0][0].configWarnings).toEqual(['config warn']);
    expect(mockRemoteStore.saveRun.mock.calls[0][0].systemNotices).toEqual(['raw notice']);
  });

  it('opens the local store with autoMigrate disabled so legacy JSONL is never imported mid-upload', async () => {
    mockSqliteStore.listRuns.mockResolvedValue([
      { run_id: 'run-1', started_at: '2026-01-01T00:00:00.000Z' },
    ]);
    mockSqliteStore.getRunReport.mockResolvedValue({
      testRun: {
        testRunName: 'Run 1',
        projectName: 'Zen',
        summary: createSummary(1),
        suites: [],
      },
    });

    await uploadLocalRunsToRemote({
      dbPath: '/tmp/history.db',
      outputDir: '/tmp/out',
      remoteConfig: { mode: 'remote', serverUrl: 'http://localhost:4000' },
      runIds: ['run-1'],
    });

    expect(vi.mocked(SqliteHistoryStore)).toHaveBeenCalledWith(
      expect.objectContaining({ dbPath: '/tmp/history.db', autoMigrate: false })
    );
  });
});
