import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CoverageReportPayload } from '@zen-reports/zen-core';
import { resolveConfig } from '../src/config/resolveConfig.js';
import { resolvePostRunCoveragePayload } from '../src/history/coverageFile.js';
import { RemoteHistoryError, RemoteHistoryStore } from '../src/history/RemoteHistoryStore.js';
import { SqliteHistoryStore } from '../src/history/sqlite/SqliteHistoryStore.js';
import { uploadLocalRunsToRemote } from '../src/history/upload.js';
import { writeRunHistory, type WriteRunHistoryOptions } from '../src/runHistoryWriter.js';

const tempDirs: string[] = [];

/**
 * Creates a tracked temporary directory cleaned up after all tests.
 *
 * @param prefix - Directory name prefix.
 * @returns Absolute temporary directory path.
 */
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Builds a minimal valid `WriteRunHistoryOptions` fixture for persistence tests.
 *
 * @param outputDir - Output directory path.
 * @param startTime - ISO-8601 run start time.
 * @param runName - Display run name.
 * @param overrides - Optional field overrides.
 * @returns Populated `WriteRunHistoryOptions` fixture.
 */
function makeRunOptions(
  outputDir: string,
  startTime: string,
  runName: string,
  overrides: Partial<WriteRunHistoryOptions> = {}
): WriteRunHistoryOptions {
  return {
    startTime,
    endedAt: startTime,
    testRunName: runName,
    projectId: 'proj-cov',
    projectName: 'Coverage Project',
    outputDir,
    runner: 'vitest',
    executionEnvironment: 'ci',
    testEnvironment: 'staging',
    summary: {
      total: 1,
      passed: 1,
      flaky: 0,
      failed: 0,
      skipped: 0,
      timedOut: 0,
      interrupted: 0,
      duration: 100,
      totalSequentialDuration: 100,
      startTime,
      endTime: startTime,
      workers: 1,
      numberOfProjects: 1,
      gitBranch: overrides.summary?.gitBranch ?? 'main',
      gitCommit: overrides.summary?.gitCommit ?? 'abc1234',
    },
    testCases: [],
    ...overrides,
  };
}

/**
 * Builds a canonical `CoverageReportPayload` fixture.
 *
 * @param linesCovered - Covered lines count for `src/foo.ts`.
 * @param runner - Runner label.
 * @returns `CoverageReportPayload` fixture.
 */
function makeCoveragePayload(linesCovered = 3, runner = 'vitest'): CoverageReportPayload {
  const linesTotal = 4;
  const pct = Math.round((linesCovered / linesTotal) * 10000) / 100;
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
    thresholds: { lines: 70 },
    thresholdPassed: pct >= 70,
    files: [
      {
        filePath: 'src/foo.ts',
        summary: {
          linesTotal,
          linesCovered,
          linesPct: pct,
          statementsTotal: linesTotal,
          statementsCovered: linesCovered,
          statementsPct: pct,
        },
        lineHits: {
          '1': 1,
          '2': linesCovered >= 2 ? 1 : 0,
          '3': linesCovered >= 3 ? 2 : 0,
          '4': linesCovered >= 4 ? 1 : 0,
        },
      },
    ],
  };
}

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('SqliteHistoryStore coverage persistence', () => {
  it('saves idempotently, queries with/without lineHits, queries file detail, and returns oldest-first history', async () => {
    const dir = makeTempDir('zen-sqlite-cov-');
    const dbPath = path.join(dir, 'history.db');
    const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });

    try {
      await store.init();

      const run1 = await store.saveRun(
        makeRunOptions(dir, '2027-01-01T10:00:00.000Z', 'Run 1', {
          summary: {
            ...makeRunOptions(dir, '2027-01-01T10:00:00.000Z', 'Run 1').summary,
            gitBranch: 'main',
          },
        })
      );
      const run2 = await store.saveRun(
        makeRunOptions(dir, '2027-01-02T10:00:00.000Z', 'Run 2', {
          summary: {
            ...makeRunOptions(dir, '2027-01-02T10:00:00.000Z', 'Run 2').summary,
            gitBranch: 'feat/cov',
          },
        })
      );

      await store.saveCoverage(run1, makeCoveragePayload(2, 'vitest'));
      // Idempotent replace for run1
      await store.saveCoverage(run1, makeCoveragePayload(3, 'vitest'));
      await store.saveCoverage(run2, makeCoveragePayload(4, 'merged'));

      const withoutLines = await store.getRunCoverage(run1, { includeLines: false });
      expect(withoutLines).not.toBeNull();
      expect(withoutLines?.summary.linesCovered).toBe(3);
      expect(withoutLines?.summary.linesPct).toBe(75);
      expect(withoutLines?.thresholds).toEqual({ lines: 70 });
      expect(withoutLines?.thresholdPassed).toBe(true);
      expect(withoutLines?.files).toHaveLength(1);
      expect(withoutLines?.files[0].lineHits).toBeUndefined();

      const withLines = await store.getRunCoverage(run1, { includeLines: true });
      expect(withLines?.files[0].lineHits).toEqual({ '1': 1, '2': 1, '3': 2, '4': 0 });

      const fileDetail = await store.getRunCoverageFile(run1, 'src/foo.ts');
      expect(fileDetail).not.toBeNull();
      expect(fileDetail?.runId).toBe(run1);
      expect(fileDetail?.lineHits).toEqual({ '1': 1, '2': 1, '3': 2, '4': 0 });

      expect(await store.getRunCoverageFile(run1, 'src/missing.ts')).toBeNull();
      expect(await store.getRunCoverage('non-existent')).toBeNull();

      const historyAll = await store.getCoverageHistory({ windowSize: 10 });
      expect(historyAll.runs.map((r) => r.run_id)).toEqual([run1, run2]);
      expect(historyAll.runs[0].summary.linesPct).toBe(75);
      expect(historyAll.runs[1].summary.linesPct).toBe(100);
      expect(historyAll.runs[1].runner).toBe('merged');

      const historyBranch = await store.getCoverageHistory({
        filters: { gitBranch: 'feat/cov' },
      });
      expect(historyBranch.runs.map((r) => r.run_id)).toEqual([run2]);

      await expect(store.saveCoverage('missing-run', makeCoveragePayload())).rejects.toThrow(
        /does not exist/
      );

      const dupPayload = makeCoveragePayload();
      dupPayload.files.push({ ...dupPayload.files[0] });
      await expect(store.saveCoverage(run1, dupPayload)).rejects.toThrow(/Duplicate coverage/);
    } finally {
      await store.close();
    }
  });
});

describe('RemoteHistoryStore coverage endpoints', () => {
  it('supports saveCoverage, getRunCoverage, getRunCoverageFile, getCoverageHistory, and 404/403 handling', async () => {
    const storedCoverage = new Map<string, CoverageReportPayload>();

    const server = http.createServer((req, res) => {
      const url = new URL(req.url!, `http://${req.headers.host}`);
      const pathname = url.pathname;

      const covMatch = pathname.match(/^\/api\/v1\/runs\/([^/]+)\/coverage$/);
      if (covMatch && req.method === 'POST') {
        const runId = decodeURIComponent(covMatch[1]);
        if (runId === 'forbidden-run') {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Project scope mismatch' }));
        }
        let body = '';
        req.on('data', (c) => {
          body += c;
        });
        req.on('end', () => {
          const payload = JSON.parse(body) as CoverageReportPayload;
          storedCoverage.set(runId, payload);
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: true,
              runId,
              fileCount: payload.files.length,
              summary: payload.summary,
            })
          );
        });
        return;
      }

      if (covMatch && req.method === 'GET') {
        const runId = decodeURIComponent(covMatch[1]);
        const cov = storedCoverage.get(runId);
        if (!cov) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Coverage not found' }));
        }
        const includeLines = url.searchParams.get('includeLines') === 'true';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            runId,
            runner: cov.runner ?? null,
            generatedAt: cov.generatedAt,
            summary: cov.summary,
            thresholds: cov.thresholds ?? null,
            thresholdPassed: cov.thresholdPassed ?? null,
            files: cov.files.map((f) => ({
              filePath: f.filePath,
              summary: f.summary,
              ...(includeLines ? { lineHits: f.lineHits } : {}),
            })),
          })
        );
      }

      const fileMatch = pathname.match(/^\/api\/v1\/runs\/([^/]+)\/coverage\/file$/);
      if (fileMatch && req.method === 'GET') {
        const runId = decodeURIComponent(fileMatch[1]);
        const filePath = url.searchParams.get('path');
        const cov = storedCoverage.get(runId);
        const file = cov?.files.find((f) => f.filePath === filePath);
        if (!file) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'File coverage not found' }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            runId,
            filePath: file.filePath,
            summary: file.summary,
            lineHits: file.lineHits ?? {},
          })
        );
      }

      if (pathname === '/api/v1/history/coverage' && req.method === 'GET') {
        if (url.searchParams.get('gitBranch') === 'legacy-404') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Not implemented' }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            runs: Array.from(storedCoverage.entries()).map(([runId, cov]) => ({
              run_id: runId,
              run_name: 'Remote Run',
              project_id: url.searchParams.get('projectId'),
              started_at: '2027-01-01T00:00:00.000Z',
              git_branch: url.searchParams.get('gitBranch') ?? 'main',
              git_commit: 'abc1234',
              runner: cov.runner ?? null,
              summary: cov.summary,
            })),
          })
        );
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;
    const serverUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const store = new RemoteHistoryStore({
        mode: 'remote',
        serverUrl,
        apiKey: 'test-key',
        projectId: 'proj-cov',
      });

      const payload = makeCoveragePayload(3, 'playwright');
      await store.saveCoverage('run-1', payload);

      const withoutLines = await store.getRunCoverage('run-1');
      expect(withoutLines?.files[0].lineHits).toBeUndefined();

      const withLines = await store.getRunCoverage('run-1', { includeLines: true });
      expect(withLines?.files[0].lineHits).toEqual({ '1': 1, '2': 1, '3': 2, '4': 0 });

      const fileDetail = await store.getRunCoverageFile('run-1', 'src/foo.ts');
      expect(fileDetail?.lineHits).toEqual({ '1': 1, '2': 1, '3': 2, '4': 0 });

      expect(await store.getRunCoverage('missing')).toBeNull();
      expect(await store.getRunCoverageFile('run-1', 'src/nope.ts')).toBeNull();

      const history = await store.getCoverageHistory({ windowSize: 20 });
      expect(history.runs).toHaveLength(1);
      expect(history.runs[0].summary.linesPct).toBe(75);

      // Graceful 404 degradation on older servers
      const legacyHistory = await store.getCoverageHistory({
        filters: { gitBranch: 'legacy-404' },
      });
      expect(legacyHistory).toEqual({ runs: [] });

      await expect(store.saveCoverage('forbidden-run', payload)).rejects.toThrow(
        RemoteHistoryError
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Config resolution & writeRunHistory / uploadLocalRunsToRemote coverage wiring', () => {
  it('resolves coverage options in resolveConfig with validation warnings and path containment', () => {
    const resolved = resolveConfig({
      coverage: {
        enabled: true,
        formats: ['cli', 'html', 'invalid-fmt'],
        outputDir: 'coverage-out',
        reportPath: '../escape/coverage-final.json',
        include: ['src/**'],
        exclude: ['**/*.test.ts'],
        thresholds: { lines: 80, statements: 75, branches: 150 },
      },
    });

    expect(resolved.coverage).toEqual({
      enabled: true,
      formats: ['cli', 'html'],
      outputDir: 'coverage-out',
      include: ['src/**'],
      exclude: ['**/*.test.ts'],
      thresholds: { lines: 80, statements: 75 },
    });
    expect(resolved.configWarnings?.some((w) => w.includes('invalid-fmt'))).toBe(true);
    expect(resolved.configWarnings?.some((w) => w.includes('coverage.thresholds.branches'))).toBe(
      true
    );
    expect(resolved.configWarnings?.some((w) => w.includes('outside the project root'))).toBe(true);
  });

  it('persists coverage via writeRunHistory locally and uploads coverage in uploadLocalRunsToRemote', async () => {
    const dir = makeTempDir('zen-writer-cov-');
    const coverage = makeCoveragePayload(4, 'vitest');
    const runOpts = makeRunOptions(dir, '2027-01-01T12:00:00.000Z', 'Cov Run', {
      coverage,
    });

    await writeRunHistory(runOpts);

    const dbPath = path.join(dir, 'history.db');
    const sqliteStore = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    let savedRunId: string;
    try {
      const runs = await sqliteStore.listRuns();
      expect(runs).toHaveLength(1);
      savedRunId = runs[0].run_id;
      const runCov = await sqliteStore.getRunCoverage(savedRunId, { includeLines: true });
      expect(runCov?.summary.linesPct).toBe(100);
    } finally {
      await sqliteStore.close();
    }

    const uploadedCoverages: Array<{ runId: string; payload: CoverageReportPayload }> = [];
    const server = http.createServer((req, res) => {
      const url = new URL(req.url!, `http://${req.headers.host}`);
      if (url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'ok' }));
      }
      if (url.pathname === '/api/v1/runs' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => {
          body += c;
        });
        req.on('end', () => {
          const parsed = JSON.parse(body) as { runId: string };
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ runId: parsed.runId }));
        });
        return;
      }
      const covMatch = url.pathname.match(/^\/api\/v1\/runs\/([^/]+)\/coverage$/);
      if (covMatch && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => {
          body += c;
        });
        req.on('end', () => {
          const parsed = JSON.parse(body) as CoverageReportPayload;
          uploadedCoverages.push({ runId: decodeURIComponent(covMatch[1]), payload: parsed });
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: true,
              runId: decodeURIComponent(covMatch[1]),
              fileCount: parsed.files.length,
              summary: parsed.summary,
            })
          );
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;

    try {
      const result = await uploadLocalRunsToRemote({
        dbPath,
        outputDir: dir,
        remoteConfig: {
          mode: 'remote',
          serverUrl: `http://127.0.0.1:${addr.port}`,
          apiKey: 'key',
          projectId: 'proj-cov',
        },
        runIds: [savedRunId],
      });

      expect(result.uploadedRunIds).toEqual([savedRunId]);
      expect(uploadedCoverages).toHaveLength(1);
      expect(uploadedCoverages[0].payload.summary.linesPct).toBe(100);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects stale auto-discovered coverage-final.json older than minMtimeMs while honoring explicit reportPath', () => {
    const dir = makeTempDir('zen-stale-cov-');
    const autoDir = path.join(dir, 'coverage-e2e');
    const explicitDir = path.join(dir, 'precomputed');
    fs.mkdirSync(autoDir, { recursive: true });
    fs.mkdirSync(explicitDir, { recursive: true });

    const autoFile = path.join(autoDir, 'coverage-final.json');
    const explicitFile = path.join(explicitDir, 'coverage-final.json');
    fs.writeFileSync(autoFile, JSON.stringify(makeCoveragePayload(2, 'playwright')), 'utf8');
    fs.writeFileSync(explicitFile, JSON.stringify(makeCoveragePayload(4, 'playwright')), 'utf8');

    const futureStartMs = Date.now() + 60_000;
    expect(
      resolvePostRunCoveragePayload(
        { enabled: true },
        dir,
        'zen-report',
        'playwright',
        futureStartMs
      )
    ).toBeNull();

    const explicitLoaded = resolvePostRunCoveragePayload(
      { enabled: true, reportPath: 'precomputed/coverage-final.json' },
      dir,
      'zen-report',
      'playwright',
      futureStartMs
    );
    expect(explicitLoaded?.summary.linesCovered).toBe(4);
  });
});
