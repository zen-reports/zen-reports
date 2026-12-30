import { afterAll, expect, test } from 'vitest';
import * as os from 'node:os';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SqliteHistoryStore } from '../src/history/sqlite/SqliteHistoryStore.js';
import { pruneRuns } from '../src/history/sqlite/cleanup.js';
import type { SqliteDatabase } from '../src/history/sqlite/types.js';
import type { ResultSummary, TestCase } from '@zen-reports/zen-core';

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

test.describe('SqliteHistoryStore Tests', () => {
  function createSummary(overrides: Partial<ResultSummary> = {}): ResultSummary {
    return {
      total: 2,
      passed: 1,
      failed: 1,
      skipped: 0,
      timedOut: 0,
      startTime: '2026-11-02T20:00:00.000Z',
      endTime: '2026-11-02T20:01:00.000Z',
      duration: 60000,
      numberOfProjects: 1,
      workers: 2,
      ...overrides,
    };
  }

  function createTestCase(overrides: Partial<TestCase> = {}): TestCase {
    return {
      title: 'should execute user login flow',
      parent: 'AuthSuite',
      project: 'chromium',
      fileName: 'auth.spec.ts',
      status: 'passed',
      duration: 150,
      attempts: 1,
      describePath: ['AuthSuite', 'Login'],
      ...overrides,
    };
  }

  test('initializes database and creates schema', async () => {
    const dbPath = path.join(makeTempDir('sqlite-history-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    expect(fs.existsSync(dbPath)).toBe(true);
    await store.close();

    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath);
    try {
      const viewCols = db.prepare('PRAGMA table_info(history_view)').all() as Array<{
        name: string;
      }>;
      const colNames = viewCols.map((c) => c.name);
      expect(colNames).toContain('runner_version');
      expect(colNames).toContain('runner');
    } finally {
      db.close();
    }
  });

  test('saves execution run and retrieves history data', async () => {
    const dbPath = path.join(makeTempDir('sqlite-history-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    const summary = createSummary();
    const testCases: TestCase[] = [
      createTestCase({ title: 'test 1', status: 'passed', duration: 120 }),
      createTestCase({
        title: 'test 2',
        status: 'failed',
        duration: 340,
        errors: [
          {
            name: 'AssertionError',
            message: 'Expected true but received false',
            stack: 'Error: stack trace here',
            location: { file: 'auth.spec.ts', line: 42, column: 10 },
            snippet: '',
            cause: null,
          },
        ],
      }),
    ];

    const runId = await store.saveRun({
      startTime: summary.startTime,
      testRunName: 'Build #100',
      projectId: 'zen-core',
      projectName: 'Zen Core',
      outputDir: path.dirname(dbPath),
      summary,
      endedAt: summary.endTime,
      testCases,
      stepCategories: { assertions: 5, actions: 10 },
    });

    expect(runId).toContain('build-100');

    const history = await store.getHistoryData();
    expect(history.runs).toHaveLength(1);
    expect(history.runs[0].run_name).toBe('Build #100');
    expect(history.runs[0].run_total).toBe(2);
    expect(history.runs[0].step_categories?.assertions).toBe(5);

    await store.close();
  });

  test('disambiguates duplicate run IDs on collision', async () => {
    const dbPath = path.join(makeTempDir('sqlite-history-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    const summary = createSummary();
    const runId1 = await store.saveRun({
      startTime: summary.startTime,
      testRunName: 'Nightly',
      projectId: 'zen-core',
      projectName: 'Zen Core',
      outputDir: path.dirname(dbPath),
      summary,
      endedAt: summary.endTime,
      testCases: [],
    });

    const runId2 = await store.saveRun({
      startTime: summary.startTime,
      testRunName: 'Nightly',
      projectId: 'zen-core',
      projectName: 'Zen Core',
      outputDir: path.dirname(dbPath),
      summary,
      endedAt: summary.endTime,
      testCases: [],
    });

    expect(runId1).not.toBe(runId2);
    expect(runId2).toBe(`${runId1}-2`);

    await store.close();
  });

  test('enforces retention policy with maxRuns pruning', async () => {
    const dbPath = path.join(makeTempDir('sqlite-history-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath, maxRuns: 2 });
    await store.init();

    for (let i = 1; i <= 3; i++) {
      const summary = createSummary({
        startTime: `2026-11-0${i}T10:00:00.000Z`,
        endTime: `2026-11-0${i}T10:01:00.000Z`,
      });

      await store.saveRun({
        startTime: summary.startTime,
        testRunName: `Run #${i}`,
        projectId: 'zen-core',
        projectName: 'Zen Core',
        outputDir: path.dirname(dbPath),
        summary,
        endedAt: summary.endTime,
        testCases: [],
      });
    }

    const history = await store.getHistoryData();
    expect(history.runs).toHaveLength(2);
    // Oldest run (#1) pruned, remaining are #2 and #3
    const runNames = history.runs.map((r) => r.run_name);
    expect(runNames).toContain('Run #2');
    expect(runNames).toContain('Run #3');
    expect(runNames).not.toContain('Run #1');

    await store.close();
  });

  test('caps getHistoryData to the most recent runs using the constructor windowSize', async () => {
    const dbPath = path.join(makeTempDir('sqlite-history-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath, windowSize: 2 });
    await store.init();

    for (let i = 1; i <= 3; i++) {
      const summary = createSummary({
        startTime: `2026-11-0${i}T10:00:00.000Z`,
        endTime: `2026-11-0${i}T10:01:00.000Z`,
      });

      await store.saveRun({
        startTime: summary.startTime,
        testRunName: `Run #${i}`,
        projectId: 'zen-core',
        projectName: 'Zen Core',
        outputDir: path.dirname(dbPath),
        summary,
        endedAt: summary.endTime,
        testCases: [],
      });
    }

    // No explicit windowSize on the call: the constructor value caps the shared window.
    const history = await store.getHistoryData();
    expect(history.runs).toHaveLength(2);
    const runNames = history.runs.map((r) => r.run_name);
    expect(runNames).toContain('Run #3');
    expect(runNames).toContain('Run #2');
    expect(runNames).not.toContain('Run #1');

    await store.close();
  });

  test('saves attachments and prunes attachment files from disk on retention limit', async () => {
    const tempDir = makeTempDir('att-test-');
    const dbPath = path.join(tempDir, 'history.db');
    const attDir = path.join(tempDir, 'attachments');
    fs.mkdirSync(attDir, { recursive: true });

    const store = new SqliteHistoryStore({ dbPath, maxRuns: 2 });
    await store.init();

    // Create 3 runs, each with a dummy attachment file
    for (let i = 1; i <= 3; i++) {
      const attFileName = `run_${i}_screen.png`;
      const attFilePath = path.join(attDir, attFileName);
      fs.writeFileSync(attFilePath, `dummy-image-data-run-${i}`);

      const summary = createSummary({
        startTime: `2026-11-0${i}T12:00:00.000Z`,
        endTime: `2026-11-0${i}T12:01:00.000Z`,
      });

      const tc = createTestCase({
        title: `test in run ${i}`,
        attachments: [
          {
            name: `screenshot-${i}`,
            contentType: 'image/png',
            path: `./attachments/${attFileName}`,
          },
        ],
      });

      await store.saveRun({
        startTime: summary.startTime,
        testRunName: `Run #${i}`,
        projectId: 'attachment-project',
        projectName: 'Attachment Project',
        outputDir: tempDir,
        summary,
        endedAt: summary.endTime,
        testCases: [tc],
      });
    }

    // Since maxRuns is 2, Run #1 should be pruned, and run_1_screen.png unlinked
    const run1AttPath = path.join(attDir, 'run_1_screen.png');
    const run2AttPath = path.join(attDir, 'run_2_screen.png');
    const run3AttPath = path.join(attDir, 'run_3_screen.png');

    expect(fs.existsSync(run1AttPath)).toBe(false);
    expect(fs.existsSync(run2AttPath)).toBe(true);
    expect(fs.existsSync(run3AttPath)).toBe(true);

    await store.close();
  });

  test('reconstructs ReportData for a historical run with getRunReport', async () => {
    const tempDir = makeTempDir('rehydrate-test-');
    const dbPath = path.join(tempDir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    const summary = createSummary({
      startTime: '2026-11-03T15:00:00.000Z',
      endTime: '2026-11-03T15:01:30.000Z',
      duration: 90000,
    });

    const tc = createTestCase({
      title: 'checkout payment',
      describePath: ['Checkout', 'Payment'],
      status: 'failed',
      duration: 540,
      errors: [
        {
          name: 'PaymentError',
          message: 'Insufficient balance',
          stack: 'PaymentError: Insufficient balance\n at checkout.spec.ts:42',
          location: { file: 'checkout.spec.ts', line: 42, column: 5 },
          snippet: 'await pay()',
          cause: null,
        },
      ],
      attachments: [
        {
          name: 'receipt',
          contentType: 'application/json',
          path: './attachments/receipt.json',
          body: '{"status":"declined"}',
        },
      ],
      steps: [
        {
          title: 'Fill card details',
          duration: 120,
          status: 'passed',
          annotations: [],
          attachments: [],
          error: null,
        },
      ],
      stdout: ['Initiating card authorization...'],
      stderr: ['Declined code 51'],
    });

    const runId = await store.saveRun({
      startTime: summary.startTime,
      testRunName: 'Payment Run #1',
      projectId: 'e-commerce',
      projectName: 'E-Commerce',
      outputDir: tempDir,
      summary,
      endedAt: summary.endTime,
      testCases: [tc],
    });

    const reportData = await store.getRunReport(runId);
    expect(reportData).not.toBeNull();
    expect(reportData?.testRun.testRunName).toBe('Payment Run #1');
    expect(reportData?.testRun.projectName).toBe('E-Commerce');
    expect(reportData?.testRun.summary.failed).toBe(1);

    const testCase = reportData?.testRun.suites[0].subSuites?.[0].subSuites?.[0].cases[0];
    expect(testCase?.title).toBe('checkout payment');
    expect(testCase?.status).toBe('failed');
    expect(testCase?.errors?.[0].message).toBe('Insufficient balance');
    expect(testCase?.attachments?.[0].name).toBe('receipt');
    expect(testCase?.attachments?.[0].body).toBe('{"status":"declined"}');
    expect(testCase?.steps).toHaveLength(1);
    expect(testCase?.steps?.[0].title).toBe('Fill card details');
    expect(testCase?.stdout?.[0]).toBe('Initiating card authorization...');
    expect(testCase?.stderr?.[0]).toBe('Declined code 51');

    const notFound = await store.getRunReport('non-existent-run');
    expect(notFound).toBeNull();

    await store.close();
  });

  test('cleans history runs and attachments with cleanHistory', async () => {
    const tempDir = makeTempDir('clean-test-');
    fs.mkdirSync(tempDir, { recursive: true });
    const dbPath = path.join(tempDir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    // Create attachments on disk
    const attDir = path.join(tempDir, 'attachments');
    fs.mkdirSync(attDir, { recursive: true });
    const attPath1 = path.join(attDir, 'file1.txt');
    const attPath2 = path.join(attDir, 'file2.txt');
    const attPath3 = path.join(attDir, 'file3.txt');
    fs.writeFileSync(attPath1, 'Attachment 1');
    fs.writeFileSync(attPath2, 'Attachment 2');
    fs.writeFileSync(attPath3, 'Attachment 3');

    // Create 3 runs
    const run1Id = await store.saveRun({
      startTime: '2026-11-01T10:00:00.000Z',
      testRunName: 'Run 1',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-01T10:00:00.000Z' }),
      endedAt: '2026-11-01T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'att1', path: './attachments/file1.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    const run2Id = await store.saveRun({
      startTime: '2026-11-02T10:00:00.000Z',
      testRunName: 'Run 2',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-02T10:00:00.000Z' }),
      endedAt: '2026-11-02T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'att2', path: './attachments/file2.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    const run3Id = await store.saveRun({
      startTime: '2026-11-03T10:00:00.000Z',
      testRunName: 'Run 3',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-03T10:00:00.000Z' }),
      endedAt: '2026-11-03T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'att3', path: './attachments/file3.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    // Test Dry Run
    const dryRunResult = await store.cleanHistory({
      recent: 1,
      dryRun: true,
      outputDir: tempDir,
    });
    expect(dryRunResult.dryRun).toBe(true);
    expect(dryRunResult.deletedRunIds).toEqual([run3Id]);
    expect(dryRunResult.deletedAttachments).toBe(1);
    expect(fs.existsSync(attPath3)).toBe(true);

    // Test Deleting Most Recent 1 Run (non-bulk: vacuumed should be false by default)
    const recentResult = await store.cleanHistory({
      recent: 1,
      dryRun: false,
      outputDir: tempDir,
    });
    expect(recentResult.deletedRunIds).toEqual([run3Id]);
    expect(recentResult.deletedAttachments).toBe(1);
    expect(recentResult.vacuumed).toBe(false);
    expect(fs.existsSync(attPath3)).toBe(false);

    // Verify run 3 is gone, 1 and 2 still remain
    expect(await store.getRunReport(run3Id)).toBeNull();
    expect(await store.getRunReport(run2Id)).not.toBeNull();
    expect(await store.getRunReport(run1Id)).not.toBeNull();

    // Test Deleting Specific Run by ID (run2Id)
    const runIdResult = await store.cleanHistory({
      runId: run2Id,
      dryRun: false,
      outputDir: tempDir,
    });
    expect(runIdResult.deletedRunIds).toEqual([run2Id]);
    expect(runIdResult.deletedAttachments).toBe(1);
    expect(fs.existsSync(attPath2)).toBe(false);
    expect(await store.getRunReport(run2Id)).toBeNull();

    // Test Deleting by runName when unique
    const runNameResult = await store.cleanHistory({
      runName: 'Run 1',
      dryRun: false,
      outputDir: tempDir,
    });
    expect(runNameResult.deletedRunIds).toEqual([run1Id]);
    expect(runNameResult.deletedAttachments).toBe(1);
    expect(fs.existsSync(attPath1)).toBe(false);
    expect(await store.getRunReport(run1Id)).toBeNull();

    // Test Ambiguous runName detection
    await store.saveRun({
      startTime: '2026-11-04T10:00:00.000Z',
      testRunName: 'Duplicate Name Run',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-04T10:00:00.000Z' }),
      endedAt: '2026-11-04T10:01:00.000Z',
      testCases: [createTestCase()],
    });
    await store.saveRun({
      startTime: '2026-11-05T10:00:00.000Z',
      testRunName: 'Duplicate Name Run',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-05T10:00:00.000Z' }),
      endedAt: '2026-11-05T10:01:00.000Z',
      testCases: [createTestCase()],
    });

    let duplicateError: (Error & { conflictingRuns?: unknown[] }) | null = null;
    try {
      await store.cleanHistory({ runName: 'Duplicate Name Run' });
    } catch (e) {
      duplicateError = e as Error & { conflictingRuns?: unknown[] };
    }
    expect(duplicateError).not.toBeNull();
    expect(duplicateError?.message).toContain('Multiple runs found');
    expect(duplicateError?.conflictingRuns).toHaveLength(2);

    // Test listRuns
    const runsList = await store.listRuns(10);
    expect(runsList).toHaveLength(2);

    // Test Deleting Multiple Runs by IDs (runIds)
    const runIdsResult = await store.cleanHistory({
      runIds: [runsList[0].run_id],
      dryRun: false,
      outputDir: tempDir,
    });
    expect(runIdsResult.deletedRunIds).toHaveLength(1);

    // Test Deleting All Remaining Runs (bulk: all=true triggers vacuum)
    const allResult = await store.cleanHistory({
      all: true,
      dryRun: false,
      outputDir: tempDir,
    });
    expect(allResult.deletedRunIds).toHaveLength(1);
    expect(allResult.vacuumed).toBe(true);

    // Test explicit vacuum method
    await store.vacuum();

    // Calling clean on empty database returns 0 affected
    const emptyResult = await store.cleanHistory({ all: true });
    expect(emptyResult.deletedRunIds).toEqual([]);
    expect(emptyResult.deletedTestCases).toBe(0);
    expect(emptyResult.vacuumed).toBe(false);

    await store.close();
  });

  test('deduplicates runIds spanning multiple 500-ID chunks in cleanHistory', async () => {
    const tempDir = makeTempDir('clean-deduplicate-test-');
    const attDir = path.join(tempDir, 'attachments');
    fs.mkdirSync(attDir, { recursive: true });
    fs.writeFileSync(path.join(attDir, 'shot.txt'), 'attachment');

    const dbPath = path.join(tempDir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    const runId = await store.saveRun({
      startTime: '2026-11-01T10:00:00.000Z',
      testRunName: 'Chunked Run',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-01T10:00:00.000Z' }),
      endedAt: '2026-11-01T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'shot', path: './attachments/shot.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    const fillerIds = Array.from({ length: 500 }, (_, i) => `non-existent-${i}`);
    const result = await store.cleanHistory({
      runIds: [runId, ...fillerIds, runId],
      dryRun: true,
      outputDir: tempDir,
    });

    expect(result.deletedRunIds).toEqual([runId]);
    expect(result.deletedTestCases).toBe(1);
    expect(result.deletedAttachments).toBe(1);

    await store.close();
  });

  test('preserves shared attachment files still referenced by surviving runs and deduplicates counts', async () => {
    const tempDir = makeTempDir('clean-shared-attachments-');
    const attDir = path.join(tempDir, 'attachments');
    fs.mkdirSync(attDir, { recursive: true });
    const sharedPath = path.join(attDir, 'shared.txt');
    const oldOnlyPath = path.join(attDir, 'old-only.txt');
    fs.writeFileSync(sharedPath, 'shared');
    fs.writeFileSync(oldOnlyPath, 'old-only');

    const dbPath = path.join(tempDir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    await store.saveRun({
      startTime: '2026-11-01T10:00:00.000Z',
      testRunName: 'Run 1',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-01T10:00:00.000Z' }),
      endedAt: '2026-11-01T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'shared', path: './attachments/shared.txt', contentType: 'text/plain' },
            { name: 'old-only', path: './attachments/old-only.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    await store.saveRun({
      startTime: '2026-11-02T10:00:00.000Z',
      testRunName: 'Run 2',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-02T10:00:00.000Z' }),
      endedAt: '2026-11-02T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'shared', path: './attachments/shared.txt', contentType: 'text/plain' },
            { name: 'old-only', path: 'attachments/old-only.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    // Latest run uses a non-prefixed path for the same shared file
    await store.saveRun({
      startTime: '2026-11-03T10:00:00.000Z',
      testRunName: 'Run 3',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-03T10:00:00.000Z' }),
      endedAt: '2026-11-03T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'shared', path: 'attachments/shared.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    // Dry run for --all deduplicates shared rows to the 2 distinct files on disk
    const allDryRun = await store.cleanHistory({ all: true, dryRun: true, outputDir: tempDir });
    expect(allDryRun.deletedAttachments).toBe(2);

    // Dry run for --keep 1 only counts old-only.txt (shared.txt is still referenced by Run 3)
    const keepDryRun = await store.cleanHistory({ keep: 1, dryRun: true, outputDir: tempDir });
    expect(keepDryRun.deletedAttachments).toBe(1);
    expect(fs.existsSync(sharedPath)).toBe(true);
    expect(fs.existsSync(oldOnlyPath)).toBe(true);

    // Deleting the oldest 2 runs removes old-only.txt and keeps shared.txt intact
    const keepResult = await store.cleanHistory({ keep: 1, dryRun: false, outputDir: tempDir });
    expect(keepResult.deletedRunIds).toHaveLength(2);
    expect(keepResult.deletedAttachments).toBe(1);
    expect(fs.existsSync(oldOnlyPath)).toBe(false);
    expect(fs.existsSync(sharedPath)).toBe(true);

    // Deleting the final run now removes shared.txt and reports 1 file deleted
    const finalResult = await store.cleanHistory({ recent: 1, dryRun: false, outputDir: tempDir });
    expect(finalResult.deletedRunIds).toHaveLength(1);
    expect(finalResult.deletedAttachments).toBe(1);
    expect(fs.existsSync(sharedPath)).toBe(false);

    await store.close();
  });

  test('pruneRuns preserves shared attachment files still referenced by retained runs', async () => {
    const tempDir = makeTempDir('prune-shared-attachments-');
    const attDir = path.join(tempDir, 'attachments');
    fs.mkdirSync(attDir, { recursive: true });
    const sharedPath = path.join(attDir, 'shared.txt');
    const oldOnlyPath = path.join(attDir, 'old-only.txt');
    fs.writeFileSync(sharedPath, 'shared');
    fs.writeFileSync(oldOnlyPath, 'old-only');

    const dbPath = path.join(tempDir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    await store.saveRun({
      startTime: '2026-11-01T10:00:00.000Z',
      testRunName: 'Old Run',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-01T10:00:00.000Z' }),
      endedAt: '2026-11-01T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'shared', path: './attachments/shared.txt', contentType: 'text/plain' },
            { name: 'old-only', path: './attachments/old-only.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    await store.saveRun({
      startTime: '2026-11-02T10:00:00.000Z',
      testRunName: 'Latest Run',
      projectId: 'suite',
      projectName: 'Suite',
      outputDir: tempDir,
      summary: createSummary({ startTime: '2026-11-02T10:00:00.000Z' }),
      endedAt: '2026-11-02T10:01:00.000Z',
      testCases: [
        createTestCase({
          attachments: [
            { name: 'shared', path: './attachments/shared.txt', contentType: 'text/plain' },
          ],
        }),
      ],
    });

    const db = (store as unknown as { db: SqliteDatabase }).db;
    pruneRuns(db, 1, dbPath, tempDir);

    expect(fs.existsSync(oldOnlyPath)).toBe(false);
    expect(fs.existsSync(sharedPath)).toBe(true);

    await store.close();
  });

  test('computes last_flaky_at and last_seen_at correctly for flaky tests in getHistoryData', async () => {
    const dbPath = path.join(makeTempDir('sqlite-history-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    // Run 1: test passes
    await store.saveRun({
      startTime: '2026-11-01T10:00:00.000Z',
      testRunName: 'Run #1',
      projectId: 'zen-core',
      projectName: 'Zen Core',
      outputDir: path.dirname(dbPath),
      summary: createSummary({
        startTime: '2026-11-01T10:00:00.000Z',
        endTime: '2026-11-01T10:01:00.000Z',
      }),
      endedAt: '2026-11-01T10:01:00.000Z',
      testCases: [
        createTestCase({
          fileName: 'flaky.spec.ts',
          parent: 'Flaky Suite',
          title: 'flaky test',
          project: 'chromium',
          status: 'passed',
        }),
      ],
    });

    // Run 2: test fails (flaky occurrence)
    await store.saveRun({
      startTime: '2026-11-02T10:00:00.000Z',
      testRunName: 'Run #2',
      projectId: 'zen-core',
      projectName: 'Zen Core',
      outputDir: path.dirname(dbPath),
      summary: createSummary({
        startTime: '2026-11-02T10:00:00.000Z',
        endTime: '2026-11-02T10:01:00.000Z',
      }),
      endedAt: '2026-11-02T10:01:00.000Z',
      testCases: [
        createTestCase({
          fileName: 'flaky.spec.ts',
          parent: 'Flaky Suite',
          title: 'flaky test',
          project: 'chromium',
          status: 'failed',
        }),
      ],
    });

    // Run 3: test passes again
    await store.saveRun({
      startTime: '2026-11-03T10:00:00.000Z',
      testRunName: 'Run #3',
      projectId: 'zen-core',
      projectName: 'Zen Core',
      outputDir: path.dirname(dbPath),
      summary: createSummary({
        startTime: '2026-11-03T10:00:00.000Z',
        endTime: '2026-11-03T10:01:00.000Z',
      }),
      endedAt: '2026-11-03T10:01:00.000Z',
      testCases: [
        createTestCase({
          fileName: 'flaky.spec.ts',
          parent: 'Flaky Suite',
          title: 'flaky test',
          project: 'chromium',
          status: 'passed',
        }),
      ],
    });

    const history = await store.getHistoryData();
    expect(history.flaky).toHaveLength(1);
    const flakyRow = history.flaky[0];
    expect(flakyRow.title).toBe('flaky test');
    expect(flakyRow.failed_runs).toBe(1);
    expect(flakyRow.passed_runs).toBe(2);
    expect(flakyRow.total_runs).toBe(3);
    expect(flakyRow.last_flaky_at).toBe('2026-11-02T10:00:00.000Z');
    expect(flakyRow.last_seen_at).toBe('2026-11-03T10:00:00.000Z');

    await store.close();
  });

  test('enforces flaky parity: coalesces NULL suite/project, guards passed_on_retry by status, groups by suite, and orders deterministically', async () => {
    const dbPath = path.join(makeTempDir('sqlite-flaky-parity-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    const saveSingle = async (
      startTime: string,
      name: string,
      tcOverrides: Parameters<typeof createTestCase>[0]
    ) => {
      await store.saveRun({
        startTime,
        testRunName: name,
        projectId: 'zen-core',
        projectName: 'Zen Core',
        outputDir: path.dirname(dbPath),
        summary: createSummary({
          startTime,
          endTime: startTime,
        }),
        endedAt: startTime,
        testCases: [createTestCase(tcOverrides)],
      });
    };

    // Test A: failed once + passed once (no retries), plus one extra passed run (2 passed, 1 failed)
    await saveSingle('2026-11-01T10:00:00.000Z', 'Run 1', {
      fileName: 'order.spec.ts',
      describePath: ['Suite A'],
      title: 'shared title',
      project: 'chromium',
      status: 'failed',
    });
    await saveSingle('2026-11-02T10:00:00.000Z', 'Run 2', {
      fileName: 'order.spec.ts',
      describePath: ['Suite A'],
      title: 'shared title',
      project: 'chromium',
      status: 'passed',
    });
    await saveSingle('2026-11-03T10:00:00.000Z', 'Run 3', {
      fileName: 'order.spec.ts',
      describePath: ['Suite A'],
      title: 'shared title',
      project: 'chromium',
      status: 'passed',
    });

    // Test B: same file/title/project in a different suite; failed once + passed on retry once.
    // Must stay separate from Suite A and rank above Suite A (higher recovered_by_retry on failed_runs tie).
    await saveSingle('2026-11-04T10:00:00.000Z', 'Run 4', {
      fileName: 'order.spec.ts',
      describePath: ['Suite B'],
      title: 'shared title',
      project: 'chromium',
      status: 'failed',
    });
    await saveSingle('2026-11-05T10:00:00.000Z', 'Run 5', {
      fileName: 'order.spec.ts',
      describePath: ['Suite B'],
      title: 'shared title',
      project: 'chromium',
      status: 'passed',
      attempts: 2,
    });
    // Later run used to verify an interrupted row with passed_on_retry = 1 does not advance last_flaky_at
    await saveSingle('2026-11-06T10:00:00.000Z', 'Run 6', {
      fileName: 'other.spec.ts',
      describePath: ['Other'],
      title: 'unrelated',
      project: 'chromium',
      status: 'passed',
    });

    // Inject anomalous rows directly into SQLite:
    // - NULL suite/project on a retry-recovered pass with passed_on_retry = 2 (counts as 1 run, coalesced to '')
    // - status = 'failed' with passed_on_retry = 1 (must NOT qualify as flaky or increment recovered_by_retry)
    // - status = 'interrupted' with passed_on_retry = 1 on Suite A in Run 6 (must advance last_seen_at only, not last_flaky_at or recovered_by_retry)
    const { DatabaseSync } = await import('node:sqlite');
    const rawDb = new DatabaseSync(dbPath);
    try {
      rawDb
        .prepare(
          `INSERT INTO history_test_cases (run_id, file, suite, title, project, status, duration_ms, attempts, failed_attempts, passed_on_retry)
           VALUES ((SELECT run_id FROM history_runs WHERE run_name = 'Run 5'), 'nulls.spec.ts', NULL, 'null fields', NULL, 'passed', 50, 3, 2, 2)`
        )
        .run();
      rawDb
        .prepare(
          `INSERT INTO history_test_cases (run_id, file, suite, title, project, status, duration_ms, attempts, failed_attempts, passed_on_retry)
           VALUES ((SELECT run_id FROM history_runs WHERE run_name = 'Run 5'), 'bad.spec.ts', 'Bad Suite', 'anomalous fail', 'chromium', 'failed', 50, 2, 1, 1)`
        )
        .run();
      rawDb
        .prepare(
          `INSERT INTO history_test_cases (run_id, file, suite, title, project, status, duration_ms, attempts, failed_attempts, passed_on_retry)
           VALUES ((SELECT run_id FROM history_runs WHERE run_name = 'Run 6'), 'order.spec.ts', 'Suite A', 'shared title', 'chromium', 'interrupted', 50, 2, 1, 1)`
        )
        .run();
    } finally {
      rawDb.close();
    }

    const history = await store.getHistoryData();
    expect(history.flaky.map((r) => `${r.suite}|${r.title}|${r.project}`)).toEqual([
      'Suite B|shared title|chromium',
      'Suite A|shared title|chromium',
      '|null fields|',
    ]);
    expect(history.flaky[0]).toMatchObject({
      failed_runs: 1,
      passed_runs: 1,
      recovered_by_retry: 1,
      total_runs: 2,
    });
    expect(history.flaky[1]).toMatchObject({
      failed_runs: 1,
      passed_runs: 2,
      recovered_by_retry: 0,
      total_runs: 4,
      last_flaky_at: '2026-11-01T10:00:00.000Z',
      last_seen_at: '2026-11-06T10:00:00.000Z',
    });
    expect(history.flaky[2]).toMatchObject({
      suite: '',
      project: '',
      recovered_by_retry: 1,
      failed_runs: 0,
      passed_runs: 1,
      total_runs: 1,
    });

    await store.close();
  });

  test('scopes every analytics section by the projectId filter', async () => {
    const dbPath = path.join(makeTempDir('sqlite-scoped-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    // Project A: a retry-recovered flaky test, a slow test, and a pass-to-fail
    // regression spread across two runs.
    await store.saveRun({
      startTime: '2026-11-01T10:00:00.000Z',
      testRunName: 'A run 1',
      projectId: 'proj-a',
      projectName: 'Project A',
      outputDir: path.dirname(dbPath),
      summary: createSummary({
        startTime: '2026-11-01T10:00:00.000Z',
        endTime: '2026-11-01T10:01:00.000Z',
      }),
      endedAt: '2026-11-01T10:01:00.000Z',
      testCases: [
        createTestCase({ title: 'flaky-a', fileName: 'a.spec.ts', attempts: 2 }),
        createTestCase({ title: 'slow-a', fileName: 'a.spec.ts', duration: 5000 }),
        createTestCase({ title: 'reg-a', fileName: 'a.spec.ts' }),
      ],
    });
    await store.saveRun({
      startTime: '2026-11-02T10:00:00.000Z',
      testRunName: 'A run 2',
      projectId: 'proj-a',
      projectName: 'Project A',
      outputDir: path.dirname(dbPath),
      summary: createSummary({
        startTime: '2026-11-02T10:00:00.000Z',
        endTime: '2026-11-02T10:01:00.000Z',
      }),
      endedAt: '2026-11-02T10:01:00.000Z',
      testCases: [
        createTestCase({ title: 'slow-a', fileName: 'a.spec.ts', duration: 6000 }),
        createTestCase({ title: 'reg-a', fileName: 'a.spec.ts', status: 'failed' }),
      ],
    });

    // Project B mirrors the pattern with distinct fixtures.
    await store.saveRun({
      startTime: '2026-11-01T12:00:00.000Z',
      testRunName: 'B run 1',
      projectId: 'proj-b',
      projectName: 'Project B',
      outputDir: path.dirname(dbPath),
      summary: createSummary({
        startTime: '2026-11-01T12:00:00.000Z',
        endTime: '2026-11-01T12:01:00.000Z',
      }),
      endedAt: '2026-11-01T12:01:00.000Z',
      testCases: [
        createTestCase({
          title: 'flaky-b',
          fileName: 'b.spec.ts',
          project: 'firefox',
          attempts: 2,
        }),
        createTestCase({
          title: 'slow-b',
          fileName: 'b.spec.ts',
          project: 'firefox',
          duration: 4000,
        }),
        createTestCase({ title: 'reg-b', fileName: 'b.spec.ts', project: 'firefox' }),
      ],
    });
    await store.saveRun({
      startTime: '2026-11-02T12:00:00.000Z',
      testRunName: 'B run 2',
      projectId: 'proj-b',
      projectName: 'Project B',
      outputDir: path.dirname(dbPath),
      summary: createSummary({
        startTime: '2026-11-02T12:00:00.000Z',
        endTime: '2026-11-02T12:01:00.000Z',
      }),
      endedAt: '2026-11-02T12:01:00.000Z',
      testCases: [
        createTestCase({
          title: 'slow-b',
          fileName: 'b.spec.ts',
          project: 'firefox',
          duration: 4000,
        }),
        createTestCase({
          title: 'reg-b',
          fileName: 'b.spec.ts',
          project: 'firefox',
          status: 'failed',
        }),
      ],
    });

    // Sanity check: unscoped analytics mix both projects.
    const unscoped = await store.getHistoryData({ windowSize: 10 });
    expect(unscoped.flaky.map((row) => row.title)).toEqual(
      expect.arrayContaining(['flaky-a', 'flaky-b'])
    );
    expect(unscoped.project_trends?.map((row) => row.project)).toContain('firefox');
    expect(unscoped.slowest.map((row) => row.title)).toContain('slow-b');

    // Every section is scoped to proj-a, matching the remote history endpoint.
    const scoped = await store.getHistoryData({ windowSize: 10, filters: { projectId: 'proj-a' } });
    expect(scoped.runs.map((run) => run.run_name)).toEqual(['A run 1', 'A run 2']);
    expect(scoped.flaky.map((row) => row.title)).toContain('flaky-a');
    expect(scoped.flaky.map((row) => row.title)).not.toContain('flaky-b');
    expect(scoped.slowest.map((row) => row.title)).toContain('slow-a');
    expect(scoped.slowest.map((row) => row.title)).not.toContain('slow-b');
    expect(scoped.regressions.map((row) => row.title)).toEqual(['reg-a']);
    expect(scoped.files?.every((row) => row.file === 'a.spec.ts')).toBe(true);
    expect(scoped.tests?.every((row) => row.file === 'a.spec.ts')).toBe(true);
    expect(scoped.project_trends?.every((row) => row.project === 'chromium')).toBe(true);

    await store.close();
  });
});

test.describe('SqliteHistoryStore getProjects', () => {
  /**
   * Builds a minimal result summary for project discovery tests.
   *
   * @param overrides - Field overrides applied on top of the defaults.
   * @returns A complete ResultSummary for saveRun.
   */
  function summary(overrides: Partial<ResultSummary> = {}): ResultSummary {
    return {
      total: 2,
      passed: 2,
      failed: 0,
      skipped: 0,
      timedOut: 0,
      startTime: '2026-11-02T20:00:00.000Z',
      endTime: '2026-11-02T20:01:00.000Z',
      duration: 60000,
      numberOfProjects: 1,
      workers: 2,
      ...overrides,
    };
  }

  test('groups runs by project, newest activity first, with latest outcome', async () => {
    const dbPath = path.join(makeTempDir('sqlite-projects-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    const runs = [
      {
        testRunName: 'Old frontend run',
        projectId: 'frontend-e2e',
        projectName: 'Frontend',
        startedAt: '2026-11-01T10:00:00.000Z',
        summary: summary({
          startTime: '2026-11-01T10:00:00.000Z',
          endTime: '2026-11-01T10:01:00.000Z',
        }),
      },
      {
        testRunName: 'New failing frontend run',
        projectId: 'frontend-e2e',
        projectName: 'Frontend',
        startedAt: '2026-11-03T10:00:00.000Z',
        summary: summary({
          startTime: '2026-11-03T10:00:00.000Z',
          endTime: '2026-11-03T10:01:00.000Z',
          passed: 1,
          failed: 1,
        }),
      },
      {
        testRunName: 'Backend run',
        projectId: 'backend-api',
        projectName: 'Backend',
        startedAt: '2026-11-02T10:00:00.000Z',
        summary: summary({
          startTime: '2026-11-02T10:00:00.000Z',
          endTime: '2026-11-02T10:01:00.000Z',
        }),
      },
    ];

    for (const run of runs) {
      await store.saveRun({
        startTime: run.startedAt,
        testRunName: run.testRunName,
        projectName: run.projectName,
        projectId: run.projectId,
        outputDir: path.dirname(dbPath),
        summary: run.summary,
        endedAt: run.summary.endTime,
        testCases: [],
      });
    }

    const projects = await store.getProjects();

    expect(projects).toHaveLength(2);
    // Newest activity first: frontend (2026-11-03) then backend (2026-11-02).
    expect(projects[0]).toEqual({
      projectId: 'frontend-e2e',
      projectName: 'Frontend',
      runCount: 2,
      lastRunAt: '2026-11-03T10:00:00.000Z',
      lastRunStatus: 'failed',
    });
    expect(projects[1]).toEqual({
      projectId: 'backend-api',
      projectName: 'Backend',
      runCount: 1,
      lastRunAt: '2026-11-02T10:00:00.000Z',
      lastRunStatus: 'passed',
    });

    await store.close();
  });

  test('requires projectId in saveRun instead of falling back to projectName', async () => {
    const dbPath = path.join(makeTempDir('sqlite-projects-'), 'history.db');
    const store = new SqliteHistoryStore({ dbPath });
    await store.init();

    await expect(
      store.saveRun({
        startTime: '2026-11-02T10:00:00.000Z',
        testRunName: 'Local run',
        projectName: 'Zen Core',
        outputDir: path.dirname(dbPath),
        summary: summary({
          startTime: '2026-11-02T10:00:00.000Z',
          endTime: '2026-11-02T10:01:00.000Z',
        }),
        endedAt: '2026-11-02T10:01:00.000Z',
        testCases: [],
      })
    ).rejects.toThrow('projectId is required for saveRun');

    await store.close();
  });

  test('derives deterministic project_id during JSONL-to-SQLite migration', async () => {
    const tmpDir = makeTempDir('sqlite-migrate-');
    const dbPath = path.join(tmpDir, 'history.db');
    const runsDir = path.join(tmpDir, 'runs');
    fs.mkdirSync(runsDir, { recursive: true });

    fs.writeFileSync(
      path.join(runsDir, 'run-1.jsonl'),
      JSON.stringify({
        run_id: 'run-1',
        run_name: 'Migrated Run 1',
        project_name: 'Zen Core!',
        started_at: '2026-11-02T10:00:00.000Z',
        ended_at: '2026-11-02T10:01:00.000Z',
        file: 'tests/a.spec.ts',
        title: 'works',
        status: 'passed',
      }) + '\n'
    );
    fs.writeFileSync(
      path.join(runsDir, 'run-2.jsonl'),
      JSON.stringify({
        run_id: 'run-2',
        run_name: 'Migrated Run 2',
        project_name: '!!!',
        started_at: '2026-11-02T11:00:00.000Z',
        ended_at: '2026-11-02T11:01:00.000Z',
        file: 'tests/b.spec.ts',
        title: 'works too',
        status: 'passed',
      }) + '\n'
    );

    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();
    const result = store.migrateFromRunsDir(runsDir);
    expect(result.migratedRuns).toBe(2);

    const projects = await store.getProjects();
    expect(projects.map((p) => p.projectId).sort()).toEqual(['default-project', 'zen-core']);

    // Verify history_meta was seeded with the latest migrated project_id ('default-project' from 11:00Z)
    await store.saveRun({
      startTime: '2026-11-02T12:00:00.000Z',
      testRunName: 'Post-migration renamed run',
      projectId: 'renamed-project',
      isDerivedProjectId: true,
      projectName: 'Renamed Project',
      outputDir: tmpDir,
      summary: summary({
        startTime: '2026-11-02T12:00:00.000Z',
        endTime: '2026-11-02T12:01:00.000Z',
      }),
      endedAt: '2026-11-02T12:01:00.000Z',
      testCases: [],
    });
    const afterRename = await store.getProjects();
    expect(afterRename.map((p) => p.projectId).sort()).toEqual(['default-project', 'zen-core']);

    await store.close();
  });

  test('queryHistoryData supports section selection and excludes skipped tests from slowest metrics', async () => {
    const tmpDir = makeTempDir('sqlite-sections-');
    const dbPath = path.join(tmpDir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();

    await store.saveRun({
      startTime: '2026-11-01T10:00:00.000Z',
      testRunName: 'Run 1',
      projectId: 'proj',
      projectName: 'Proj',
      outputDir: tmpDir,
      summary: summary({
        startTime: '2026-11-01T10:00:00.000Z',
        endTime: '2026-11-01T10:01:00.000Z',
        total: 2,
        passed: 1,
        skipped: 1,
      }),
      endedAt: '2026-11-01T10:01:00.000Z',
      testCases: [
        {
          title: 'steady test',
          parent: 'Suite',
          describePath: ['Suite'],
          project: 'chromium',
          fileName: 'steady.spec.ts',
          status: 'passed',
          duration: 1000,
          attempts: 1,
        },
      ],
    });

    await store.saveRun({
      startTime: '2026-11-02T10:00:00.000Z',
      testRunName: 'Run 2',
      projectId: 'proj',
      projectName: 'Proj',
      outputDir: tmpDir,
      summary: summary({
        startTime: '2026-11-02T10:00:00.000Z',
        endTime: '2026-11-02T10:01:00.000Z',
        total: 2,
        passed: 1,
        skipped: 1,
      }),
      endedAt: '2026-11-02T10:01:00.000Z',
      testCases: [
        {
          title: 'steady test',
          parent: 'Suite',
          describePath: ['Suite'],
          project: 'chromium',
          fileName: 'steady.spec.ts',
          status: 'skipped',
          duration: 0,
          attempts: 1,
        },
        {
          title: 'only skipped test',
          parent: 'Suite',
          describePath: ['Suite'],
          project: 'chromium',
          fileName: 'skipped.spec.ts',
          status: 'skipped',
          duration: 0,
          attempts: 1,
        },
      ],
    });

    const slowOnly = await store.getHistoryData({ windowSize: 50, sections: ['slowest'] });
    expect(slowOnly.runs).toEqual([]);
    expect(slowOnly.flaky).toEqual([]);
    expect(slowOnly.regressions).toEqual([]);
    expect(slowOnly.files).toEqual([]);
    expect(slowOnly.tests).toEqual([]);
    expect(slowOnly.project_trends).toEqual([]);
    expect(slowOnly.slowest).toHaveLength(1);
    expect(slowOnly.slowest[0].title).toBe('steady test');
    expect(slowOnly.slowest[0].avg_duration_ms).toBe(1000);
    expect(slowOnly.slowest[0].max_duration_ms).toBe(1000);
    expect(slowOnly.slowest[0].last_duration_ms).toBe(1000);
    expect(slowOnly.slowest[0].runs).toBe(1);
    expect(slowOnly.slowest[0].last_run_status).toBe('skipped');

    const runsOnly = await store.getHistoryData({ windowSize: 50, sections: ['runs'] });
    expect(runsOnly.runs).toHaveLength(2);
    expect(runsOnly.slowest).toEqual([]);
    expect(runsOnly.runs[0].project_durations).toBeUndefined();

    await store.close();
  });

  test('migrateFromRunsDir skips already-migrated files and ignores empty files', async () => {
    const tmpDir = makeTempDir('sqlite-migrate-skip-');
    const dbPath = path.join(tmpDir, 'history.db');
    const runsDir = path.join(tmpDir, 'runs');
    fs.mkdirSync(runsDir, { recursive: true });

    fs.writeFileSync(path.join(runsDir, 'empty.jsonl'), '');
    const record = JSON.stringify({
      run_id: 'run-skip-1',
      run_name: 'Already Migrated',
      project_name: 'Proj',
      started_at: '2026-11-02T10:00:00.000Z',
      ended_at: '2026-11-02T10:01:00.000Z',
      file: 'tests/a.spec.ts',
      title: 'works',
      status: 'passed',
    });
    fs.writeFileSync(path.join(runsDir, 'run-skip-1.jsonl'), `\n${record}\n`);

    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();
    const first = store.migrateFromRunsDir(runsDir);
    expect(first.migratedRuns).toBe(1);
    expect(first.migratedTestCases).toBe(1);

    // Append malformed trailing data after migration; skipping via header peek must not read or warn on it.
    fs.appendFileSync(path.join(runsDir, 'run-skip-1.jsonl'), '{not-valid-json\n');
    const warnCalls: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnCalls.push(args.map(String).join(' '));
    };
    try {
      const second = store.migrateFromRunsDir(runsDir);
      expect(second.migratedRuns).toBe(0);
      expect(second.skippedRuns).toBe(1);
      expect(warnCalls).toEqual([]);
    } finally {
      console.warn = origWarn;
    }

    await store.close();
  });

  test('migrateFromRunsDir locates a valid header spanning past the 64 KB chunk boundary', async () => {
    const tmpDir = makeTempDir('sqlite-migrate-chunk-');
    const dbPath = path.join(tmpDir, 'history.db');
    const runsDir = path.join(tmpDir, 'runs');
    fs.mkdirSync(runsDir, { recursive: true });

    // Place a 3-byte UTF-8 character ('€') straddling the 65,536-byte chunk boundary inside a corrupted line.
    const line1 = '{corrupt-line-1\n';
    const padLen = 65_536 - Buffer.byteLength(line1, 'utf8') - 2;
    const line2 = `{${'x'.repeat(padLen - 1)}€-tail\n`;
    const header = JSON.stringify({
      run_id: 'run-chunk-1',
      run_name: 'Chunk Boundary Run',
      project_name: 'Proj',
      started_at: '2026-11-03T10:00:00.000Z',
      ended_at: '2026-11-03T10:01:00.000Z',
      file: 'tests/chunk.spec.ts',
      title: 'survives chunk boundary',
      status: 'passed',
    });
    const filePath = path.join(runsDir, 'run-chunk-1.jsonl');
    fs.writeFileSync(filePath, `${line1}${line2}${header}\n`);

    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();

    const warnCalls: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnCalls.push(args.map(String).join(' '));
    };
    try {
      const first = store.migrateFromRunsDir(runsDir);
      expect(first.migratedRuns).toBe(1);
      expect(first.migratedTestCases).toBe(1);
      // Only the two corrupted header-prefix lines should warn (once each).
      expect(warnCalls).toHaveLength(2);

      // Verify a second pass skips the already-migrated run without re-warning on prefix lines or reading line 4.
      fs.appendFileSync(filePath, '{trailing-corrupt\n');
      warnCalls.length = 0;
      const second = store.migrateFromRunsDir(runsDir);
      expect(second.migratedRuns).toBe(0);
      expect(second.skippedRuns).toBe(1);
      expect(warnCalls).toEqual([]);
    } finally {
      console.warn = origWarn;
    }

    await store.close();
  });

  test('migrateFromRunsDir caches skipped JSONL files in history_meta and invalidates on change or DB deletion', async () => {
    const tmpDir = makeTempDir('sqlite-migrate-cache-');
    const dbPath = path.join(tmpDir, 'history.db');
    const runsDir = path.join(tmpDir, 'runs');
    fs.mkdirSync(runsDir, { recursive: true });

    const record = JSON.stringify({
      run_id: 'run-cache-1',
      run_name: 'Cached Run',
      project_name: 'Proj',
      started_at: '2026-11-04T10:00:00.000Z',
      ended_at: '2026-11-04T10:01:00.000Z',
      file: 'tests/cache.spec.ts',
      title: 'cached test',
      status: 'passed',
    });
    const filePath = path.join(runsDir, 'run-cache-1.jsonl');
    fs.writeFileSync(filePath, `${record}\n`);
    const fixedTime = new Date('2026-11-04T10:02:00.000Z');
    fs.utimesSync(filePath, fixedTime, fixedTime);

    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();

    // First pass imports the run and persists its skip-cache entry in history_meta.
    const first = store.migrateFromRunsDir(runsDir);
    expect(first.migratedRuns).toBe(1);

    const originalStat = fs.statSync(filePath);
    const corruptedSameSize = 'x'.repeat(originalStat.size);

    const warnCalls: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnCalls.push(args.map(String).join(' '));
    };
    try {
      // Overwrite content while preserving exact size and mtime: second pass must hit cache and skip without warning.
      fs.writeFileSync(filePath, corruptedSameSize);
      fs.utimesSync(filePath, fixedTime, fixedTime);
      const second = store.migrateFromRunsDir(runsDir);
      expect(second.migratedRuns).toBe(0);
      expect(second.skippedRuns).toBe(1);
      expect(warnCalls).toEqual([]);

      // Changing file size invalidates the cache entry, so the corrupted content is re-read and warns.
      fs.appendFileSync(filePath, '\n');
      const third = store.migrateFromRunsDir(runsDir);
      expect(third.migratedRuns).toBe(0);
      expect(third.skippedRuns).toBe(0);
      expect(warnCalls.length).toBeGreaterThan(0);

      // Restore valid content and delete the run from SQLite: cache must not mask missing DB rows.
      fs.writeFileSync(filePath, `${record}\n`);
      await store.cleanHistory({ runId: 'run-cache-1' });
      const fourth = store.migrateFromRunsDir(runsDir);
      expect(fourth.migratedRuns).toBe(1);
      expect(fourth.skippedRuns).toBe(0);
    } finally {
      console.warn = origWarn;
    }

    await store.close();
  });

  test('migrateFromRunsDir handles mtime-only invalidation, malformed cache, non-files, and cleanup', async () => {
    const tmpDir = makeTempDir('sqlite-migrate-cache-edge-');
    const dbPath = path.join(tmpDir, 'history.db');
    const runsDir = path.join(tmpDir, 'runs');
    fs.mkdirSync(runsDir, { recursive: true });
    // Non-file directory ending in .jsonl must be skipped without throwing.
    fs.mkdirSync(path.join(runsDir, 'subdir.jsonl'));

    const record = JSON.stringify({
      run_id: 'run-cache-edge-1',
      run_name: 'Cache Edge Run',
      project_name: 'Proj',
      started_at: '2026-11-05T10:00:00.000Z',
      ended_at: '2026-11-05T10:01:00.000Z',
      file: 'tests/edge.spec.ts',
      title: 'edge test',
      status: 'passed',
    });
    const filePath = path.join(runsDir, 'run-cache-edge-1.jsonl');
    fs.writeFileSync(filePath, `${record}\n`);
    const t1 = new Date('2026-11-05T10:02:00.000Z');
    const t2 = new Date('2026-11-05T10:03:00.000Z');
    fs.utimesSync(filePath, t1, t1);

    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();
    const { DatabaseSync } = await import('node:sqlite');
    const cacheKey = `jsonl_skip_cache:${path.resolve(runsDir)}`;

    const warnCalls: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnCalls.push(args.map(String).join(' '));
    };
    try {
      // Seed malformed cache payload; migration must ignore it and succeed.
      const inspectDb = new DatabaseSync(dbPath);
      inspectDb
        .prepare('INSERT OR REPLACE INTO history_meta (key, value) VALUES (?, ?)')
        .run(cacheKey, '{not-json');
      inspectDb.close();

      expect(store.migrateFromRunsDir(runsDir).migratedRuns).toBe(1);

      // Overwrite with same byte size, change mtime only -> cache invalidates and warns.
      const size = fs.statSync(filePath).size;
      fs.writeFileSync(filePath, 'z'.repeat(size));
      fs.utimesSync(filePath, t2, t2);
      const afterMtimeChange = store.migrateFromRunsDir(runsDir);
      expect(afterMtimeChange.skippedRuns).toBe(0);
      expect(warnCalls.length).toBeGreaterThan(0);

      // Restore valid record, re-cache, then migrate with deleteSourceFiles=true to clear cache entry.
      fs.writeFileSync(filePath, `${record}\n`);
      fs.utimesSync(filePath, t1, t1);
      expect(store.migrateFromRunsDir(runsDir).skippedRuns).toBe(1);
      store.migrateFromRunsDir(runsDir, true);

      const afterCleanDb = new DatabaseSync(dbPath);
      expect(
        afterCleanDb.prepare('SELECT value FROM history_meta WHERE key = ?').get(cacheKey)
      ).toBeUndefined();

      // Seed a stale cache entry for an empty runs dir and confirm early return clears it.
      fs.rmSync(path.join(runsDir, 'subdir.jsonl'), { recursive: true });
      afterCleanDb
        .prepare('INSERT OR REPLACE INTO history_meta (key, value) VALUES (?, ?)')
        .run(cacheKey, JSON.stringify({ 'gone.jsonl': { size: 1, mtimeMs: 1, runId: 'old' } }));
      afterCleanDb.close();

      expect(store.migrateFromRunsDir(runsDir).totalFiles).toBe(0);

      const afterEmptyDb = new DatabaseSync(dbPath);
      expect(
        afterEmptyDb.prepare('SELECT value FROM history_meta WHERE key = ?').get(cacheKey)
      ).toBeUndefined();
      afterEmptyDb.close();
    } finally {
      console.warn = origWarn;
    }

    await store.close();
  });

  test('trims project names and normalizes whitespace-only values to null on write and JSONL migration', async () => {
    const tmpDir = makeTempDir('sqlite-project-trim-');
    const dbPath = path.join(tmpDir, 'history.db');
    const runsDir = path.join(tmpDir, 'runs');
    fs.mkdirSync(runsDir, { recursive: true });

    const legacyRecord = JSON.stringify({
      run_id: 'run-legacy-proj',
      run_name: 'Legacy Run',
      project_name: 'Proj',
      started_at: '2026-11-01T10:00:00.000Z',
      ended_at: '2026-11-01T10:01:00.000Z',
      file: 'tests/a.spec.ts',
      title: 'legacy test',
      project: '  chromium  ',
      status: 'passed',
      duration_ms: 1500,
    });
    const legacyBlankRecord = JSON.stringify({
      run_id: 'run-legacy-proj',
      run_name: 'Legacy Run',
      project_name: 'Proj',
      started_at: '2026-11-01T10:00:00.000Z',
      ended_at: '2026-11-01T10:01:00.000Z',
      file: 'tests/b.spec.ts',
      title: 'legacy blank',
      project: '   ',
      status: 'passed',
      duration_ms: 500,
    });
    fs.writeFileSync(
      path.join(runsDir, 'run-legacy-proj.jsonl'),
      `${legacyRecord}\n${legacyBlankRecord}\n`
    );

    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    await store.init();
    store.migrateFromRunsDir(runsDir);

    await store.saveRun({
      startTime: '2026-11-02T10:00:00.000Z',
      endedAt: '2026-11-02T10:01:00.000Z',
      testRunName: 'Live Run',
      projectId: 'proj',
      projectName: 'Proj',
      outputDir: tmpDir,
      summary: {
        total: 2,
        passed: 2,
        failed: 0,
        skipped: 0,
        timedOut: 0,
        startTime: '2026-11-02T10:00:00.000Z',
        endTime: '2026-11-02T10:01:00.000Z',
        duration: 2000,
        numberOfProjects: 1,
        workers: 1,
      },
      testCases: [
        {
          id: 't-1',
          fileName: 'tests/a.spec.ts',
          title: 'live padded',
          project: '  chromium  ',
          status: 'passed',
          duration: 2000,
          attempts: 1,
          attachments: [{ name: 'trace.zip', path: 'trace.zip' }],
        },
        {
          id: 't-2',
          fileName: 'tests/b.spec.ts',
          title: 'live blank',
          project: '   ',
          status: 'passed',
          duration: 750,
          attempts: 1,
          attachments: [{ name: 'shot.png', path: 'shot.png' }],
        },
      ],
    } as never);

    const history = await store.getHistoryData();
    const legacyRun = history.runs.find((r) => r.run_id === 'run-legacy-proj');
    const liveRun = history.runs.find((r) => r.run_name === 'Live Run');
    expect(legacyRun?.project_durations).toEqual({ chromium: 1.5 });
    expect(liveRun?.project_durations).toEqual({ chromium: 2 });

    const { DatabaseSync } = await import('node:sqlite');
    const verifyDb = new DatabaseSync(dbPath);
    const tcRows = verifyDb
      .prepare('SELECT title, project FROM history_test_cases ORDER BY title ASC')
      .all() as { title: string; project: string | null }[];
    expect(tcRows).toEqual([
      { title: 'legacy blank', project: null },
      { title: 'legacy test', project: 'chromium' },
      { title: 'live blank', project: null },
      { title: 'live padded', project: 'chromium' },
    ]);
    const attRows = verifyDb
      .prepare('SELECT test_title, project FROM history_attachments ORDER BY test_title ASC')
      .all() as { test_title: string; project: string | null }[];
    expect(attRows).toEqual([
      { test_title: 'live blank', project: null },
      { test_title: 'live padded', project: 'chromium' },
    ]);
    verifyDb.close();

    await store.close();
  });
});
