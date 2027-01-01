import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CoverageReportPayload } from '@zen-reports/zen-core';
import { SqliteHistoryStore } from '@zen-reports/zen-runtime';
import { handleCoverage } from '../bin/commands/coverage.js';

const tempDirs: string[] = [];

/**
 * Creates a tracked temporary directory cleaned up after all tests.
 *
 * @param prefix - Directory name prefix.
 * @returns Absolute temporary directory path.
 */
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Builds a minimal valid `CoverageReportPayload` fixture.
 *
 * @param filePath - Relative POSIX file path.
 * @param lineHits - 1-based line hit map.
 * @param runner - Runner name.
 * @returns Canonical `CoverageReportPayload`.
 */
function makePayload(
  filePath: string,
  lineHits: Record<string, number>,
  runner = 'vitest'
): CoverageReportPayload {
  const linesTotal = Object.keys(lineHits).length;
  const linesCovered = Object.values(lineHits).filter((h) => h > 0).length;
  const pct = linesTotal > 0 ? Math.round((linesCovered / linesTotal) * 10000) / 100 : null;
  return {
    schemaVersion: 1,
    runner,
    generatedAt: '2027-01-01T00:00:00.000Z',
    summary: {
      linesTotal,
      linesCovered,
      linesPct: pct,
      statementsTotal: linesTotal,
      statementsCovered: linesCovered,
      statementsPct: pct,
    },
    files: [
      {
        filePath,
        summary: {
          linesTotal,
          linesCovered,
          linesPct: pct,
          statementsTotal: linesTotal,
          statementsCovered: linesCovered,
          statementsPct: pct,
        },
        lineHits,
      },
    ],
  };
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('CLI coverage commands', () => {
  it('merges coverage-final.json files and generates formatted outputs', async () => {
    const dir = makeTempDir('zen-cli-cov-merge-');
    const fileA = join(dir, 'cov-a.json');
    const fileB = join(dir, 'cov-b.json');
    const outDir = join(dir, 'cov-merged');

    writeFileSync(fileA, JSON.stringify(makePayload('src/app.ts', { '1': 1, '2': 0 })), 'utf8');
    writeFileSync(fileB, JSON.stringify(makePayload('src/app.ts', { '1': 0, '2': 2 })), 'utf8');

    await handleCoverage(
      [
        'merge',
        'cov-a.json',
        'cov-b.json',
        '--output',
        'cov-merged',
        '--format',
        'json,html,markdown',
      ],
      dir
    );

    expect(existsSync(join(outDir, 'coverage-final.json'))).toBe(true);
    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'coverage-summary.md'))).toBe(true);

    const merged = JSON.parse(
      readFileSync(join(outDir, 'coverage-final.json'), 'utf8')
    ) as CoverageReportPayload;
    expect(merged.runner).toBe('merged');
    expect(merged.summary.linesCovered).toBe(2);
    expect(merged.summary.linesPct).toBe(100);
  });

  it('formats an existing coverage-final.json via zr coverage report', async () => {
    const dir = makeTempDir('zen-cli-cov-rep-');
    const covDir = join(dir, 'coverage');
    mkdirSync(covDir, { recursive: true });
    writeFileSync(
      join(covDir, 'coverage-final.json'),
      JSON.stringify(makePayload('src/lib.ts', { '1': 2 })),
      'utf8'
    );

    await handleCoverage(
      [
        'report',
        '--input',
        'coverage/coverage-final.json',
        '--output',
        'cov-html',
        '--format',
        'html',
      ],
      dir
    );

    expect(existsSync(join(dir, 'cov-html', 'index.html'))).toBe(true);

    await expect(
      handleCoverage(['report', '--input', 'coverage/coverage-final.json', '--format', 'lcov'], dir)
    ).rejects.toThrow(/Unknown coverage format/);
  });

  it('uploads coverage to local SQLite and remote server via zr coverage upload', async () => {
    const dir = makeTempDir('zen-cli-cov-up-');
    const reportDir = join(dir, 'zen-report');
    mkdirSync(reportDir, { recursive: true });
    const covJsonPath = join(dir, 'cov.json');
    writeFileSync(
      covJsonPath,
      JSON.stringify(makePayload('src/mod.ts', { '1': 1, '2': 1 })),
      'utf8'
    );

    const dbPath = join(reportDir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    let runId: string;
    try {
      runId = await store.saveRun({
        startTime: '2027-01-01T00:00:00.000Z',
        endedAt: '2027-01-01T00:01:00.000Z',
        testRunName: 'CLI Upload Run',
        projectId: 'proj-cli-cov',
        projectName: 'CLI Cov',
        outputDir: reportDir,
        runner: 'vitest',
        summary: {
          total: 1,
          passed: 1,
          failed: 0,
          skipped: 0,
          timedOut: 0,
          duration: 100,
          startTime: '2027-01-01T00:00:00.000Z',
          endTime: '2027-01-01T00:01:00.000Z',
          numberOfProjects: 1,
        },
        testCases: [],
      });
    } finally {
      await store.close();
    }

    await handleCoverage(['upload', runId, '--input', 'cov.json'], dir);

    const verifyStore = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    try {
      const savedCov = await verifyStore.getRunCoverage(runId, { includeLines: true });
      expect(savedCov?.summary.linesPct).toBe(100);
      expect(savedCov?.files[0].lineHits).toEqual({ '1': 1, '2': 1 });
    } finally {
      await verifyStore.close();
    }

    let postedRunId = '';
    const server = http.createServer((req, res) => {
      const match = req.url?.match(/^\/api\/v1\/runs\/([^/]+)\/coverage$/);
      if (match && req.method === 'POST') {
        postedRunId = decodeURIComponent(match[1]);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({ success: true, runId: postedRunId, fileCount: 1, summary: {} })
        );
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;

    try {
      await handleCoverage(
        [
          'upload',
          runId,
          '--input',
          'cov.json',
          '--remote',
          '--server-url',
          `http://127.0.0.1:${addr.port}`,
          '--api-key',
          'test-key',
          '--project-id',
          'proj-cli-cov',
        ],
        dir
      );
      expect(postedRunId).toBe(runId);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
