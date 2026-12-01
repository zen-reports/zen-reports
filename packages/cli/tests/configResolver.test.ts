import { afterAll, expect, test } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteHistoryStore } from '../src/history/SqliteHistoryStore';
import { resolveRunNumber } from '../src/configResolver';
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

/**
 * Saves a run with the given name into a fresh SQLite history database.
 * @param dbPath - Absolute path to the history database.
 * @param testRunName - Run name embedded in the history record.
 * @param startTime - ISO start time of the run.
 * @returns {Promise<void>} Resolves when the run is saved.
 */
async function seedRun(dbPath: string, testRunName: string, startTime: string): Promise<void> {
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
      title: 'seeded case',
      parent: 'SeedSuite',
      project: 'chromium',
      fileName: 'seed.spec.ts',
      status: 'passed',
      duration: 10,
      attempts: 1,
      describePath: ['SeedSuite'],
    },
  ];
  const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
  try {
    await store.saveRun({
      startTime,
      testRunName,
      rawTestRunName: 'Seed Run #{N}',
      executorName: 'seed',
      executorEmail: 'seed@example.com',
      projectName: 'seed',
      outputDir: path.dirname(dbPath),
      summary,
      endedAt: '2026-12-01T10:01:00.000Z',
      testCases,
    });
  } finally {
    await store.close();
  }
}

test.describe('resolveRunNumber', () => {
  test('returns 1 for a fresh output directory', () => {
    const outputDir = makeTempDir('run-number-out-');
    expect(resolveRunNumber(outputDir, outputDir)).toBe(1);
  });

  test('returns max existing run number plus one from the SQLite database', async () => {
    const outputDir = makeTempDir('run-number-out-');
    const dbPath = path.join(outputDir, 'history.db');
    await seedRun(dbPath, 'Unit Tests Run #5', '2026-11-01T10:00:00.000Z');
    await seedRun(dbPath, 'Unit Tests Run #12', '2026-11-02T10:00:00.000Z');

    expect(resolveRunNumber(outputDir, outputDir)).toBe(13);
  });

  test('falls back to the history.json export when no database exists', () => {
    const outputDir = makeTempDir('run-number-out-');
    fs.writeFileSync(
      path.join(outputDir, 'history.json'),
      JSON.stringify({
        generated_at: '2026-12-01T10:00:00.000Z',
        runs: [
          { run_id: 'a', run_name: 'Unit Tests Run #3' },
          { run_id: 'b', run_name: 'Unit Tests Run #7' },
        ],
      })
    );

    expect(resolveRunNumber(outputDir, outputDir)).toBe(8);
  });
});
