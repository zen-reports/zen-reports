import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CoverageReportPayload } from '@zen-reports/zen-core';
import { SqliteHistoryStore } from '@zen-reports/zen-runtime';
import { ZenVitestReporter } from '../src/lib/reporter.js';

const tempDirs: string[] = [];

/**
 * Creates a tracked temporary directory inside `test-results/` cleaned up after all tests.
 *
 * @param prefix - Directory name prefix.
 * @returns Absolute temporary directory path.
 */
function makeTempDir(prefix: string): string {
  const base = path.join(process.cwd(), 'test-results');
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ZenVitestReporter coverage wiring', () => {
  it('captures onCoverage payload and persists it via writeRunHistory after saveRun', async () => {
    const outDir = makeTempDir('zen-vt-cov-wiring-');
    const reporter = new ZenVitestReporter({
      outputDir: outDir,
      projectName: 'Vitest Cov Wiring',
      history: { mode: 'local', projectId: 'proj-vt-cov' },
      coverage: { enabled: true },
      consoleProgress: false,
    });

    reporter.onInit({ config: { maxWorkers: 1 } });
    reporter.onTestCaseResult({
      id: 'tc-1',
      name: 'passes',
      module: { moduleId: 'tests/sample.test.ts' },
      result: () => ({ state: 'passed' }),
      diagnostic: () => ({ duration: 10 }),
    });

    const payload: CoverageReportPayload = {
      schemaVersion: 1,
      runner: 'vitest',
      generatedAt: '2027-01-01T00:00:00.000Z',
      summary: {
        linesTotal: 2,
        linesCovered: 2,
        linesPct: 100,
        statementsTotal: 2,
        statementsCovered: 2,
        statementsPct: 100,
      },
      files: [
        {
          filePath: 'src/index.ts',
          summary: {
            linesTotal: 2,
            linesCovered: 2,
            linesPct: 100,
            statementsTotal: 2,
            statementsCovered: 2,
            statementsPct: 100,
          },
          lineHits: { '1': 1, '2': 1 },
        },
      ],
    };

    reporter.onCoverage(payload);
    await reporter.onTestRunEnd();

    const dbPath = path.join(outDir, 'history.db');
    expect(fs.existsSync(dbPath)).toBe(true);

    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    try {
      const runs = await store.listRuns();
      expect(runs).toHaveLength(1);
      const cov = await store.getRunCoverage(runs[0].run_id, { includeLines: true });
      expect(cov?.summary.linesPct).toBe(100);
      expect(cov?.files[0].filePath).toBe('src/index.ts');
      expect(cov?.files[0].lineHits).toEqual({ '1': 1, '2': 1 });
    } finally {
      await store.close();
    }
  });
});
