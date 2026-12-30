import { afterAll, expect, test, vi } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  RemoteHistoryError,
  RemoteHistoryStore,
  RemoteNetworkError,
} from '../src/history/RemoteHistoryStore';
import type { WriteRunHistoryOptions } from '../src/runHistoryWriter';

interface MockRunDto {
  id: string;
  runName: string;
  projectName: string;
  startedAt: string;
  endedAt: string;
  runDurationMs: number;
  runSequentialDurationMs: number | null;
  runTotal: number;
  runPassed: number;
  runFailed: number;
  runSkipped: number;
  runTimedOut: number;
  runInterrupted: number;
  runWorkers: number | null;
  runProjects: number | null;
  gitBranch: string | null;
  gitCommit: string | null;
  gitCommitFull: string | null;
  runnerVersion?: string | null;
  runner?: string | null;
  osName?: string | null;
}

interface MockTestCaseDto {
  id?: string;
  file: string;
  suite?: string | null;
  title: string;
  project?: string | null;
  status: 'passed' | 'failed' | 'skipped' | 'timedOut' | 'interrupted';
  durationMs: number;
  attempts: number;
  failedAttempts: number;
  passedOnRetry: number;
  errorMessage?: string | null;
  errorLine?: number | null;
  errorFile?: string | null;
  tags?: string[];
  errorStack?: string | null;
  stepsJson?: unknown;
  failedAttemptsJson?: unknown;
  stdoutJson?: unknown;
  stderrJson?: unknown;
  details?: {
    errorStack?: string | null;
    stepsJson?: unknown | null;
    failedAttemptsJson?: unknown | null;
    stdoutJson?: unknown | null;
    stderrJson?: unknown | null;
  } | null;
  attachments?: Array<{
    name: string;
    contentType?: string | null;
    s3Url?: string | null;
    bodyText?: string | null;
    url?: string | null;
  }>;
}

interface MockReportPayload {
  run: MockRunDto;
  testCases: MockTestCaseDto[];
}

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

test.describe('RemoteHistoryStore env fallbacks', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('falls back to ZEN_SERVER_URL, ZEN_SERVER_API_KEY, and ZEN_PROJECT_ID when options omit them', () => {
    vi.stubEnv('ZEN_SERVER_URL', 'https://env-server.example.com/');
    vi.stubEnv('ZEN_SERVER_API_KEY', 'env-api-key');
    vi.stubEnv('ZEN_PROJECT_ID', 'env-project');
    const store = new RemoteHistoryStore({ mode: 'remote' });
    expect(store.serverUrl).toBe('https://env-server.example.com');
    expect(store.apiKey).toBe('env-api-key');
    expect(store.projectId).toBe('env-project');
  });
});

test.describe('RemoteHistoryStore Client', () => {
  let serverUrl = process.env.ZEN_SERVER_URL || 'http://localhost:3000';
  const apiKey = process.env.ZEN_SERVER_API_KEY || 'zr_live_dev_api_key_12345';
  let mockServer: http.Server | null = null;
  let usedMock = false;

  test.beforeAll(async () => {
    // If running in CI or if the local service is not reachable, fall back to an in-memory mock server.
    // In local development with running Docker containers, tests connect to the real server on localhost:3000.
    const isLocalServerAvailable = await fetch(`${serverUrl}/health`)
      .then((res) => res.ok)
      .catch(() => false);

    if (process.env.CI || !isLocalServerAvailable) {
      usedMock = true;
      const inMemoryRuns: MockRunDto[] = [];
      const inMemoryReports: Record<string, MockReportPayload> = {};

      mockServer = http.createServer((req, res) => {
        const parsedUrl = new URL(req.url!, `http://${req.headers.host}`);
        const pathname = parsedUrl.pathname;

        if (pathname === '/health' && req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }));
        }

        if (pathname.includes('/attachments/presign') && req.method === 'POST') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(
            JSON.stringify({
              uploadUrl: `http://${req.headers.host}/mock-s3-upload`,
              storageKey: 'mock-storage-key-123',
            })
          );
        }

        if (pathname === '/mock-s3-upload' && req.method === 'PUT') {
          res.writeHead(200);
          return res.end();
        }

        if (pathname === '/api/v1/runs' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });
          req.on('end', () => {
            const payload = JSON.parse(body);
            const runDto: MockRunDto = {
              id: payload.runId,
              runName: payload.runName,
              projectName: payload.projectName,
              startedAt: payload.startedAt,
              endedAt: payload.endedAt,
              runDurationMs: payload.runDurationMs,
              runSequentialDurationMs: payload.runSequentialDurationMs ?? null,
              runTotal: payload.runTotal,
              runPassed: payload.runPassed,
              runFailed: payload.runFailed,
              runSkipped: payload.runSkipped,
              runTimedOut: payload.runTimedOut,
              runInterrupted: payload.runInterrupted,
              runWorkers: payload.runWorkers ?? null,
              runProjects: payload.runProjects ?? null,
              gitBranch: payload.gitBranch ?? null,
              gitCommit: payload.gitCommit ?? null,
              gitCommitFull: payload.gitCommitFull ?? null,
              runnerVersion: payload.runnerVersion ?? null,
              runner: payload.runner ?? null,
              osName: payload.osName ?? null,
            };

            inMemoryRuns.push(runDto);

            inMemoryReports[payload.runId] = {
              run: runDto,
              testCases: (payload.testCases || []).map((tc: MockTestCaseDto) => ({
                id: tc.id,
                file: tc.file,
                suite: tc.suite,
                title: tc.title,
                project: tc.project,
                status: tc.status,
                durationMs: tc.durationMs,
                attempts: tc.attempts,
                failedAttempts: tc.failedAttempts,
                passedOnRetry: tc.passedOnRetry,
                errorMessage: tc.errorMessage,
                errorLine: tc.errorLine,
                errorFile: tc.errorFile,
                tags: tc.tags,
                details: {
                  errorStack: tc.errorStack ?? null,
                  stepsJson: tc.stepsJson ?? null,
                  failedAttemptsJson: tc.failedAttemptsJson ?? null,
                  stdoutJson: tc.stdoutJson ?? null,
                  stderrJson: tc.stderrJson ?? null,
                },
                attachments: (payload.attachments || [])
                  .filter(
                    (a: { file?: string; title?: string }) =>
                      a.file === tc.file && a.title === tc.title
                  )
                  .map(
                    (a: {
                      name: string;
                      contentType?: string;
                      s3Key?: string;
                      bodyText?: string;
                    }) => ({
                      name: a.name,
                      contentType: a.contentType ?? null,
                      s3Url: a.s3Key ? `http://${req.headers.host}/mock-download/${a.s3Key}` : null,
                      bodyText: a.bodyText ?? null,
                      url: null,
                    })
                  ),
              })),
            };

            res.writeHead(201, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ runId: payload.runId }));
          });
          return;
        }

        if (pathname === '/api/v1/runs' && req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ data: inMemoryRuns }));
        }

        const testDetailMatch = pathname.match(/^\/api\/v1\/runs\/([^/]+)\/tests\/(.+)$/);
        if (testDetailMatch && req.method === 'GET') {
          const runId = decodeURIComponent(testDetailMatch[1]);
          const testId = decodeURIComponent(testDetailMatch[2]);
          const report = inMemoryReports[runId];
          const tc = report?.testCases.find((t) => t.id === testId);
          if (!report || !tc) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Test case not found' }));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(
            JSON.stringify({
              ...tc,
              details: tc.details ?? null,
              attachments: tc.attachments ?? [],
            })
          );
        }

        if (pathname.startsWith('/api/v1/runs/') && req.method === 'GET') {
          const runId = decodeURIComponent(pathname.replace('/api/v1/runs/', ''));
          const report = inMemoryReports[runId];
          if (!report) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Run not found' }));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(report));
        }

        res.writeHead(404);
        res.end();
      });

      await new Promise<void>((resolve) => {
        mockServer!.listen(0, '127.0.0.1', () => {
          const address = mockServer!.address() as AddressInfo;
          serverUrl = `http://127.0.0.1:${address.port}`;
          resolve();
        });
      });
    }
  });

  test.afterAll(async () => {
    if (mockServer) {
      await new Promise<void>((resolve) => mockServer!.close(() => resolve()));
    }
  });

  test('uploads run and queries history from backend server', async () => {
    // 1. Verify health
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl,
      apiKey,
      projectId: process.env.ZEN_DEV_PROJECT_ID || 'default-project',
    });

    await store.init();

    // 2. Prepare test attachment
    const testOutputDir = makeTempDir('remote-store-');
    fs.mkdirSync(testOutputDir, { recursive: true });
    const dummyScreenshot = path.join(testOutputDir, 'remote-screen.png');
    fs.writeFileSync(dummyScreenshot, 'dummy png content');

    const runOptions: WriteRunHistoryOptions = {
      startTime: '2026-11-04T17:00:00.000Z',
      endedAt: '2026-11-04T17:01:00.000Z',
      testRunName: 'Remote Client Test Run',
      projectName: 'Playwright E2E Suite',
      outputDir: testOutputDir,
      runner: 'playwright',
      summary: {
        total: 1,
        passed: 1,
        flaky: 1,
        failed: 0,
        skipped: 0,
        timedOut: 0,
        interrupted: 0,
        duration: 60000,
        totalSequentialDuration: 60000,
        startTime: '2026-11-04T17:00:00.000Z',
        endTime: '2026-11-04T17:01:00.000Z',
        workers: 1,
        numberOfProjects: 1,
        playwrightVersion: '1.65.0',
      },
      testCases: [
        {
          fileName: 'tests/remote.spec.ts',
          parent: 'Remote Suite',
          title: 'verifies client remote persistence',
          project: 'chromium',
          status: 'passed',
          duration: 1200,
          attempts: 2,
          failedAttempts: [
            {
              status: 'failed',
              duration: 800,
              error: {
                name: 'Error',
                message: 'boom',
                stack: 'boom stack',
                location: null,
                snippet: '',
                cause: null,
              },
            },
          ],
          steps: [
            {
              title: 'ping remote server',
              duration: 50,
              status: 'passed',
              annotations: [],
              attachments: [],
              error: null,
            },
          ],
          stdout: ['Remote ping ok'],
          attachments: [
            {
              name: 'screenshot',
              contentType: 'image/png',
              path: dummyScreenshot,
            },
          ],
        },
      ],
    };

    const savedRunId = await store.saveRun(runOptions);
    expect(savedRunId).toBeTruthy();

    // 3. Query history data
    const historyData = await store.getHistoryData({ windowSize: 10 });
    expect(historyData.runs.length).toBeGreaterThan(0);
    const foundRun = historyData.runs.find((r) => r.run_id === savedRunId);
    expect(foundRun).toBeTruthy();
    expect(foundRun?.run_name).toBe('Remote Client Test Run');
    expect(foundRun?.runner).toBe('playwright');
    expect(foundRun?.runner_version).toBe('1.65.0');

    // 4. Query full run report
    const reportData = await store.getRunReport(savedRunId);
    expect(reportData).toBeTruthy();
    expect(reportData?.testRun.testRunName).toBe('Remote Client Test Run');
    expect(reportData?.testRun.runner).toBe('playwright');
    expect(reportData?.testRun.summary.playwrightVersion).toBe('1.65.0');
    expect(reportData?.testRun.summary.total).toBe(1);

    // 5. Verify per-test details round-trip (steps, stdout, retries, attachments)
    const singleCase = reportData?.testRun.suites[0]?.subSuites?.[0]?.cases[0];
    expect(singleCase?.steps?.[0]?.title).toBe('ping remote server');
    expect(singleCase?.stdout).toEqual(['Remote ping ok']);
    expect(singleCase?.attempts).toBe(2);
    expect(singleCase?.failedAttempts?.[0]?.status).toBe('failed');
    expect(singleCase?.attachments?.[0]?.name).toBe('screenshot');
    const attachmentPathPattern = usedMock ? /mock-download/ : /^https?:\/\//;
    expect(singleCase?.attachments?.[0]?.path).toMatch(attachmentPathPattern);

    await store.close();
  });
});

test.describe('RemoteHistoryStore projectId scoping', () => {
  test('sends projectId on saveRun and presign, and filters getHistoryData by projectId', async () => {
    const capturedPosts: Array<{ projectId?: string; projectName?: string }> = [];
    const capturedPresignBodies: Array<{ projectId?: string }> = [];
    const capturedHistoryQueries: string[] = [];
    const capturedRunsQueries: string[] = [];

    const storedRuns: Array<{
      id: string;
      runName: string;
      projectId: string;
      projectName: string;
      startedAt: string;
      endedAt: string;
      runDurationMs: number;
      runSequentialDurationMs: number | null;
      runTotal: number;
      runPassed: number;
      runFailed: number;
      runSkipped: number;
      runTimedOut: number;
      runInterrupted: number;
      runWorkers: number | null;
      runProjects: number | null;
      gitBranch: string | null;
      gitCommit: string | null;
      gitCommitFull: string | null;
    }> = [];

    const server = http.createServer((req, res) => {
      const parsedUrl = new URL(req.url!, `http://${req.headers.host}`);
      const pathname = parsedUrl.pathname;

      if (pathname.includes('/attachments/presign') && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          capturedPresignBodies.push(JSON.parse(body));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              uploadUrl: `http://${req.headers.host}/mock-put`,
              storageKey: 'key-1',
            })
          );
        });
        return;
      }

      if (pathname === '/mock-put' && req.method === 'PUT') {
        res.writeHead(200);
        return res.end();
      }

      if (pathname === '/api/v1/runs' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          const payload = JSON.parse(body);
          capturedPosts.push({ projectId: payload.projectId, projectName: payload.projectName });
          storedRuns.push({
            id: payload.runId,
            runName: payload.runName,
            projectId: payload.projectId,
            projectName: payload.projectName,
            startedAt: payload.startedAt,
            endedAt: payload.endedAt,
            runDurationMs: payload.runDurationMs,
            runSequentialDurationMs: null,
            runTotal: payload.runTotal,
            runPassed: payload.runPassed,
            runFailed: payload.runFailed,
            runSkipped: payload.runSkipped,
            runTimedOut: payload.runTimedOut,
            runInterrupted: payload.runInterrupted,
            runWorkers: 1,
            runProjects: 1,
            gitBranch: null,
            gitCommit: null,
            gitCommitFull: null,
          });
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ runId: payload.runId }));
        });
        return;
      }

      if (pathname === '/api/v1/history' && req.method === 'GET') {
        const pid = parsedUrl.searchParams.get('projectId');
        capturedHistoryQueries.push(pid ?? '');
        if (capturedHistoryQueries.length === 2) {
          // Exercise fallback to /api/v1/runs on 404
          res.writeHead(404);
          return res.end();
        }
        const filtered = pid ? storedRuns.filter((r) => r.projectId === pid) : storedRuns;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            generated_at: new Date().toISOString(),
            runs: filtered.map((r) => ({
              run_id: r.id,
              run_name: r.runName,
              started_at: r.startedAt,
              run_duration_ms: r.runDurationMs,
              run_total: r.runTotal,
              run_passed: r.runPassed,
              run_flaky: 0,
              run_failed: r.runFailed,
              run_skipped: r.runSkipped,
              run_timed_out: r.runTimedOut,
              run_interrupted: r.runInterrupted,
              pass_rate: 100,
            })),
            flaky: [],
            regressions: [],
            slowest: [],
            files: [],
            tests: [],
          })
        );
      }

      if (pathname === '/api/v1/runs' && req.method === 'GET') {
        const pid = parsedUrl.searchParams.get('projectId');
        capturedRunsQueries.push(pid ?? '');
        const filtered = pid ? storedRuns.filter((r) => r.projectId === pid) : storedRuns;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ data: filtered }));
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${address.port}`;

    try {
      const tmpDir = makeTempDir('remote-proj-');
      const attPath = path.join(tmpDir, 'att.txt');
      fs.writeFileSync(attPath, 'hello');

      const baseOptions = (
        projectName: string,
        runName: string,
        start: string
      ): WriteRunHistoryOptions => ({
        startTime: start,
        endedAt: start,
        testRunName: runName,
        projectName,
        outputDir: tmpDir,
        runner: 'playwright',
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
          startTime: start,
          endTime: start,
          workers: 1,
          numberOfProjects: 1,
        },
        testCases: [
          {
            fileName: 'a.spec.ts',
            parent: 'Suite',
            project: 'chromium',
            title: 'test',
            status: 'passed',
            duration: 100,
            attachments: [{ name: 'att', contentType: 'text/plain', path: attPath }],
          },
        ],
      });

      const storeA = new RemoteHistoryStore({
        mode: 'remote',
        serverUrl: url,
        apiKey: 'org-key',
        projectId: 'proj-alpha',
      });
      await storeA.saveRun(
        baseOptions('Alpha Display Name', 'Alpha Run', '2026-11-01T10:00:00.000Z')
      );

      const storeB = new RemoteHistoryStore({
        mode: 'remote',
        serverUrl: url,
        apiKey: 'org-key',
        projectId: 'proj-beta',
      });
      await storeB.saveRun(baseOptions('proj-beta', 'Beta Run', '2026-11-01T11:00:00.000Z'));

      expect(capturedPosts).toEqual([
        { projectId: 'proj-alpha', projectName: 'Alpha Display Name' },
        { projectId: 'proj-beta', projectName: 'proj-beta' },
      ]);
      expect(capturedPresignBodies).toEqual([
        expect.objectContaining({ projectId: 'proj-alpha' }),
        expect.objectContaining({ projectId: 'proj-beta' }),
      ]);

      // First query hits /api/v1/history?projectId=proj-alpha
      const historyA = await storeA.getHistoryData({ windowSize: 10 });
      expect(historyA.runs.map((r) => r.run_name)).toEqual(['Alpha Run']);
      expect(capturedHistoryQueries[0]).toBe('proj-alpha');

      // Second query triggers 404 fallback to /api/v1/runs?projectId=proj-beta
      const historyB = await storeB.getHistoryData({ windowSize: 10 });
      expect(historyB.runs.map((r) => r.run_name)).toEqual(['Beta Run']);
      expect(capturedRunsQueries[0]).toBe('proj-beta');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('throws RemoteHistoryError on 400 and 403 project-scope responses', async () => {
    const server = http.createServer((req, res) => {
      const parsedUrl = new URL(req.url!, `http://${req.headers.host}`);
      if (parsedUrl.pathname === '/api/v1/history') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'API key is scoped to project "proj-a"' }));
      }
      if (parsedUrl.pathname.startsWith('/api/v1/runs/') && req.method === 'GET') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Run belongs to another project' }));
      }
      if (parsedUrl.pathname === '/api/v1/runs' && req.method === 'POST') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'projectId is required for project-scoped keys' }));
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${address.port}`;

    try {
      const store = new RemoteHistoryStore({
        mode: 'remote',
        serverUrl: url,
        apiKey: 'scoped-key',
        projectId: 'proj-b',
      });

      await expect(store.getHistoryData({ windowSize: 10 })).rejects.toThrow(RemoteHistoryError);
      await expect(store.getHistoryData({ windowSize: 10 })).rejects.toThrow(/proj-a/);
      await expect(store.getRunReport('other-run')).rejects.toThrow(/another project/);

      const missingProjectStore = new RemoteHistoryStore({
        mode: 'remote',
        serverUrl: url,
        apiKey: 'scoped-key',
      });
      await expect(
        missingProjectStore.saveRun({
          startTime: '2026-11-01T10:00:00.000Z',
          endedAt: '2026-11-01T10:00:01.000Z',
          testRunName: 'Run',
          projectName: 'proj-b',
          outputDir: os.tmpdir(),
          summary: {
            total: 0,
            passed: 0,
            flaky: 0,
            failed: 0,
            skipped: 0,
            timedOut: 0,
            interrupted: 0,
            duration: 0,
            totalSequentialDuration: 0,
            startTime: '2026-11-01T10:00:00.000Z',
            endTime: '2026-11-01T10:00:01.000Z',
            workers: 1,
            numberOfProjects: 1,
          },
          testCases: [],
        })
      ).rejects.toThrow(/explicit projectId/);

      await expect(
        store.saveRun({
          startTime: '2026-11-01T10:00:00.000Z',
          endedAt: '2026-11-01T10:00:01.000Z',
          testRunName: 'Run',
          projectName: 'proj-b',
          outputDir: os.tmpdir(),
          summary: {
            total: 0,
            passed: 0,
            flaky: 0,
            failed: 0,
            skipped: 0,
            timedOut: 0,
            interrupted: 0,
            duration: 0,
            totalSequentialDuration: 0,
            startTime: '2026-11-01T10:00:00.000Z',
            endTime: '2026-11-01T10:00:01.000Z',
            workers: 1,
            numberOfProjects: 1,
          },
          testCases: [],
        })
      ).rejects.toThrow(/400/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

test.describe('RemoteHistoryStore fetch and parse error handling', () => {
  test.afterEach(() => {
    vi.restoreAllMocks();
  });

  test('getHistoryData wraps unreachable network errors with RemoteNetworkError and redacts userinfo', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://user:secret@unreachable.example.test',
    });

    const err = await store.getHistoryData({ windowSize: 10 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RemoteNetworkError);
    expect((err as RemoteNetworkError).kind).toBe('unreachable');
    expect((err as Error).message).not.toMatch(/user:secret/);
  });

  test('getHistoryData times out using timeoutMs and reports RemoteNetworkError(timeout)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal;
          if (signal?.aborted) {
            const err = new Error('The operation was aborted.');
            err.name = 'AbortError';
            reject(err);
            return;
          }
          signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted.');
            err.name = 'AbortError';
            reject(err);
          });
        })
    );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://slow.example.test',
      timeoutMs: 25,
    });

    await expect(store.getHistoryData({ windowSize: 10 })).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'timeout',
    });
  });

  test('getHistoryData throws RemoteNetworkError(invalid-json) on non-JSON 200 response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<html>proxy error</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://proxy.example.test',
    });

    await expect(store.getHistoryData({ windowSize: 10 })).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'invalid-json',
    });
  });

  test('getHistoryData rejects non-array data in /api/v1/runs fallback', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { not: 'an array' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://legacy.example.test',
    });

    await expect(store.getHistoryData({ windowSize: 10 })).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'invalid-response',
    });
  });

  test('getHistoryData fast-fails fallback when shared deadline is already exhausted', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Promise<Response>((resolve) => {
          setTimeout(() => resolve(new Response('Not Found', { status: 404 })), 40);
        })
    );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://slow-fallback.example.test',
      timeoutMs: 25,
    });

    const err = await store.getHistoryData({ windowSize: 10 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RemoteNetworkError);
    expect((err as RemoteNetworkError).kind).toBe('timeout');
    expect((err as Error).message).toMatch(/timed out before starting/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  test('fetchWithTimeout rethrows caller-supplied AbortSignal error without misreporting timeout', async () => {
    const callerError = new Error('Caller cancelled');
    callerError.name = 'AbortError';
    const callerController = new AbortController();
    callerController.abort(callerError);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (init?.signal?.aborted) {
        throw init.signal.reason ?? callerError;
      }
      return new Response('{}', { status: 200 });
    });

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://cancel.example.test',
      timeoutMs: 5000,
    });

    const fetchWithTimeout = (
      store as unknown as {
        fetchWithTimeout: (url: string, init?: RequestInit) => Promise<Response>;
      }
    ).fetchWithTimeout.bind(store);

    await expect(
      fetchWithTimeout('https://cancel.example.test/api/v1/history', {
        signal: callerController.signal,
      })
    ).rejects.toBe(callerError);
  });

  test('getHistoryData normalizes null data in /api/v1/runs fallback to empty array', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://legacy.example.test',
    });

    const history = await store.getHistoryData({ windowSize: 10 });
    expect(history.runs).toEqual([]);
  });

  test('getHistoryData rejects malformed happy-path HistoryData payloads', async () => {
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://api.example.test',
    });

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(['not', 'an', 'object']), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ runs: 'not-an-array', flaky: [], regressions: [], slowest: [] }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ runs: [], flaky: [], regressions: [], slowest: [], files: {} }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    await expect(store.getHistoryData({ windowSize: 10 })).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'invalid-response',
    });
    await expect(store.getHistoryData({ windowSize: 10 })).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'invalid-response',
    });
    await expect(store.getHistoryData({ windowSize: 10 })).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'invalid-response',
    });
  });

  test('getHistoryData handles invalid startedAt timestamps without NaN sort errors', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'run-valid',
                runName: 'Valid',
                startedAt: '2026-11-02T10:00:00.000Z',
                runDurationMs: 1000,
                runTotal: 1,
                runPassed: 1,
                runFailed: 0,
                runSkipped: 0,
                runTimedOut: 0,
                runInterrupted: 0,
              },
              {
                id: 'run-invalid',
                runName: 'Invalid',
                startedAt: 'not-a-date',
                runDurationMs: 500,
                runTotal: 1,
                runPassed: 1,
                runFailed: 0,
                runSkipped: 0,
                runTimedOut: 0,
                runInterrupted: 0,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://legacy.example.test',
    });

    const history = await store.getHistoryData({ windowSize: 10 });
    expect(history.runs.map((r) => r.run_id)).toEqual(['run-invalid', 'run-valid']);
    expect(history.runs[0]?.started_at).toBe('1970-01-01T00:00:00.000Z');
    expect(Number.isNaN(new Date(history.runs[0]!.started_at).getTime())).toBe(false);
    expect(history.runs[1]?.started_at).toBe('2026-11-02T10:00:00.000Z');
  });

  test('getHistoryAnalytics throws RemoteNetworkError(invalid-json) on non-JSON 200 response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('not json', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      })
    );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://proxy.example.test',
    });

    await expect(store.getHistoryAnalytics(10)).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'invalid-json',
    });
  });

  test('getProjects throws RemoteNetworkError(unreachable) on network failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://unreachable.example.test',
    });

    await expect(store.getProjects()).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'unreachable',
    });
  });

  test('getProjects rejects non-array data with RemoteNetworkError(invalid-response)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: { not: 'an array' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://legacy.example.test',
    });

    await expect(store.getProjects()).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'invalid-response',
    });
  });

  test('saveRun wraps network failure in RemoteNetworkError(unreachable)', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://unreachable.example.test',
      projectId: 'proj-a',
    });

    await expect(
      store.saveRun({
        startTime: '2026-11-01T10:00:00.000Z',
        endedAt: '2026-11-01T10:00:01.000Z',
        testRunName: 'Run',
        projectName: 'proj-a',
        outputDir: os.tmpdir(),
        summary: {
          total: 0,
          passed: 0,
          flaky: 0,
          failed: 0,
          skipped: 0,
          timedOut: 0,
          interrupted: 0,
          duration: 0,
          totalSequentialDuration: 0,
          startTime: '2026-11-01T10:00:00.000Z',
          endTime: '2026-11-01T10:00:01.000Z',
          workers: 1,
          numberOfProjects: 1,
        },
        testCases: [],
      })
    ).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'unreachable',
    });
  });

  test('uploadAttachmentFile warns on upload failure instead of swallowing silently', async () => {
    const tmpDir = makeTempDir('zen-upload-warn-');
    const filePath = path.join(tmpDir, 'trace.zip');
    fs.writeFileSync(filePath, 'dummy');

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadUrl: 'https://s3.example.test/put', s3Key: 'k1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockRejectedValueOnce(new TypeError('socket hang up'));

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://api.example.test',
    });

    const upload = (
      store as unknown as {
        uploadAttachmentFile: (
          runId: string,
          item: {
            file: string;
            title: string;
            project?: string;
            name: string;
            contentType?: string;
            absPath: string;
            size: number;
          }
        ) => Promise<{ ok: true; s3Key: string } | { ok: false; notice: Record<string, unknown> }>;
      }
    ).uploadAttachmentFile.bind(store);

    const result = await upload('run-1', {
      file: 'a.spec.ts',
      title: 'uploads trace',
      name: 'trace.zip',
      contentType: 'application/zip',
      absPath: filePath,
      size: 5,
    });
    expect(result).toMatchObject({
      ok: false,
      notice: {
        severity: 'error',
        category: 'network-error',
      },
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Attachment upload "trace.zip"'));
  });

  test('getRunReport throws RemoteNetworkError(invalid-json) on non-JSON 200 response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('not json', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      })
    );

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://proxy.example.test',
    });

    await expect(store.getRunReport('run-123')).rejects.toMatchObject({
      name: 'RemoteNetworkError',
      kind: 'invalid-json',
    });
  });
});

test.describe('RemoteHistoryStore attachment upload bounds', () => {
  test.afterEach(() => {
    vi.restoreAllMocks();
  });

  test('rejects non-positive or non-finite uploadTimeoutMs', () => {
    for (const uploadTimeoutMs of [
      0,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(() => new RemoteHistoryStore({ mode: 'remote', uploadTimeoutMs })).toThrow(
        /uploadTimeoutMs/
      );
    }
  });

  test('rejects non-positive or non-finite maxAttachmentSizeBytes', () => {
    for (const maxAttachmentSizeBytes of [
      0,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(() => new RemoteHistoryStore({ mode: 'remote', maxAttachmentSizeBytes })).toThrow(
        /maxAttachmentSizeBytes/
      );
    }
  });

  test('applies default uploadTimeoutMs (300000 ms) and maxAttachmentSizeBytes (200 MiB)', () => {
    const store = new RemoteHistoryStore({ mode: 'remote' });
    expect(store.uploadTimeoutMs).toBe(300_000);
    expect(store.maxAttachmentSizeBytes).toBe(200 * 1024 * 1024);
  });

  test('derives the default uploadTimeoutMs from a larger timeoutMs', () => {
    const store = new RemoteHistoryStore({ mode: 'remote', timeoutMs: 420_000 });
    expect(store.uploadTimeoutMs).toBe(420_000);
  });

  test('honors explicit uploadTimeoutMs and maxAttachmentSizeBytes', () => {
    const store = new RemoteHistoryStore({
      mode: 'remote',
      uploadTimeoutMs: 1_500,
      maxAttachmentSizeBytes: 4_096,
    });
    expect(store.uploadTimeoutMs).toBe(1_500);
    expect(store.maxAttachmentSizeBytes).toBe(4_096);
  });

  test('skips attachments above maxAttachmentSizeBytes without calling presign', async () => {
    const tmpDir = makeTempDir('zen-upload-skip-');
    const filePath = path.join(tmpDir, 'big-trace.zip');
    fs.writeFileSync(filePath, Buffer.alloc(3 * 1024 * 1024, 'x'));

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://api.example.test',
      maxAttachmentSizeBytes: 1024 * 1024,
    });

    const upload = (
      store as unknown as {
        uploadAttachmentFile: (
          runId: string,
          item: {
            file: string;
            title: string;
            project?: string;
            name: string;
            contentType?: string;
            absPath: string;
            size: number;
          }
        ) => Promise<{ ok: true; s3Key: string } | { ok: false; notice: Record<string, unknown> }>;
      }
    ).uploadAttachmentFile.bind(store);

    const result = await upload('run-1', {
      file: 'a.spec.ts',
      title: 'captures trace',
      name: 'big-trace.zip',
      contentType: 'application/zip',
      absPath: filePath,
      size: 3 * 1024 * 1024,
    });

    expect(result).toMatchObject({
      ok: false,
      notice: {
        severity: 'warning',
        category: 'size-limit',
        attachment: {
          name: 'big-trace.zip',
          sizeBytes: 3 * 1024 * 1024,
          testFile: 'a.spec.ts',
          testTitle: 'captures trace',
          testId: 'run-1::default::a.spec.ts::captures trace',
        },
      },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('big-trace.zip'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('3.00 MiB'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('1.00 MiB'));
  });

  test('streams the attachment body with Content-Length and duplex half', async () => {
    const tmpDir = makeTempDir('zen-upload-stream-');
    const filePath = path.join(tmpDir, 'trace.zip');
    const content = Buffer.from('zen-streaming-attachment-payload');
    fs.writeFileSync(filePath, content);

    let putInit: RequestInit | undefined;
    let receivedBytes = 0;

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadUrl: 'https://s3.example.test/put', s3Key: 'k1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockImplementation(async (_url, init) => {
        putInit = init;
        const body = init?.body;
        if (body instanceof ReadableStream) {
          const reader = body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) {
              break;
            }
            if (value) {
              receivedBytes += value.byteLength;
            }
          }
        }
        return new Response(null, { status: 200 });
      });

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://api.example.test',
    });

    const upload = (
      store as unknown as {
        uploadAttachmentFile: (
          runId: string,
          item: {
            file: string;
            title: string;
            project?: string;
            name: string;
            contentType?: string;
            absPath: string;
            size: number;
          }
        ) => Promise<{ ok: true; s3Key: string } | { ok: false; notice: Record<string, unknown> }>;
      }
    ).uploadAttachmentFile.bind(store);

    const result = await upload('run-1', {
      file: 'a.spec.ts',
      title: 'streams trace',
      name: 'trace.zip',
      contentType: 'application/zip',
      absPath: filePath,
      size: content.byteLength,
    });

    expect(result).toEqual({ ok: true, s3Key: 'k1' });
    expect(putInit).toMatchObject({ method: 'PUT', duplex: 'half' });
    expect((putInit?.headers as Record<string, string>)['Content-Length']).toBe(
      String(content.byteLength)
    );
    expect(receivedBytes).toBe(content.byteLength);
    expect(putInit?.body).toBeInstanceOf(ReadableStream);
  });

  test('honors presign uploadTimeoutMs hint only when omitted locally, clamping and keeping timeoutMs floor', async () => {
    const tmpDir = makeTempDir('zen-presign-hint-');
    const filePath = path.join(tmpDir, 'trace.zip');
    fs.writeFileSync(filePath, 'payload');

    const runWithHint = async (
      storeOpts: { timeoutMs?: number; uploadTimeoutMs?: number },
      presignHint: unknown
    ): Promise<number | undefined> => {
      const store = new RemoteHistoryStore({
        mode: 'remote',
        serverUrl: 'https://api.example.test',
        ...storeOpts,
      });
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              uploadUrl: 'https://s3.example.test/put',
              s3Key: 'k1',
              uploadTimeoutMs: presignHint,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(new Response('', { status: 200 }));

      let capturedTimeout: number | undefined;
      const origFetchWithTimeout = (
        store as unknown as {
          fetchWithTimeout: (
            url: string,
            init?: RequestInit,
            timeoutMs?: number
          ) => Promise<Response>;
        }
      ).fetchWithTimeout.bind(store);
      vi.spyOn(
        store as unknown as {
          fetchWithTimeout: (
            url: string,
            init?: RequestInit,
            timeoutMs?: number
          ) => Promise<Response>;
        },
        'fetchWithTimeout'
      ).mockImplementation(async (url, init, timeoutMs) => {
        if (url.includes('/put')) capturedTimeout = timeoutMs;
        return origFetchWithTimeout(url, init, timeoutMs);
      });

      const upload = (
        store as unknown as {
          uploadAttachmentFile: (
            runId: string,
            item: {
              file: string;
              title: string;
              name: string;
              contentType?: string;
              absPath: string;
              size: number;
            }
          ) => Promise<
            { ok: true; s3Key: string } | { ok: false; notice: Record<string, unknown> }
          >;
        }
      ).uploadAttachmentFile.bind(store);

      const res = await upload('run-1', {
        file: 'a.spec.ts',
        title: 'hint test',
        name: 'trace.zip',
        contentType: 'application/zip',
        absPath: filePath,
        size: 7,
      });
      expect(res).toEqual({ ok: true, s3Key: 'k1' });
      fetchSpy.mockRestore();
      return capturedTimeout;
    };

    // Valid hint applied when uploadTimeoutMs is omitted locally
    expect(await runWithHint({}, 120_000)).toBe(120_000);
    // Explicit local uploadTimeoutMs overrides server hint
    expect(await runWithHint({ uploadTimeoutMs: 45_000 }, 120_000)).toBe(45_000);
    // Invalid hint falls back to derived default
    expect(await runWithHint({}, -10)).toBe(300_000);
    // Hint smaller than caller timeoutMs never undercuts timeoutMs
    expect(await runWithHint({ timeoutMs: 600_000 }, 300_000)).toBe(600_000);
    // Oversized hint is clamped to 1 hour (3_600_000 ms)
    expect(await runWithHint({}, 1e12)).toBe(3_600_000);
  });

  test('bounds the presigned PUT with uploadTimeoutMs instead of timeoutMs', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadUrl: 'https://s3.example.test/put', s3Key: 'k1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockImplementation(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            const signal = init?.signal;
            if (signal?.aborted) {
              const err = new Error('The operation was aborted.');
              err.name = 'AbortError';
              reject(err);
              return;
            }
            signal?.addEventListener('abort', () => {
              const err = new Error('The operation was aborted.');
              err.name = 'AbortError';
              reject(err);
            });
          })
      );

    const tmpDir = makeTempDir('zen-upload-bounded-');
    const filePath = path.join(tmpDir, 'trace.zip');
    fs.writeFileSync(filePath, 'dummy');

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://api.example.test',
      timeoutMs: 10_000,
      uploadTimeoutMs: 100,
    });

    const upload = (
      store as unknown as {
        uploadAttachmentFile: (
          runId: string,
          item: {
            file: string;
            title: string;
            project?: string;
            name: string;
            contentType?: string;
            absPath: string;
            size: number;
          }
        ) => Promise<{ ok: true; s3Key: string } | { ok: false; notice: Record<string, unknown> }>;
      }
    ).uploadAttachmentFile.bind(store);

    const result = await upload('run-1', {
      file: 'a.spec.ts',
      title: 'times out',
      name: 'trace.zip',
      contentType: 'application/zip',
      absPath: filePath,
      size: 5,
    });

    expect(result).toMatchObject({
      ok: false,
      notice: {
        severity: 'error',
        category: 'upload-timeout',
        reason: 'upload timed out after 100ms',
      },
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('timed out after 100ms'));
  });

  test('maps ENOENT, presign rejection/malformed JSON/timeout, and PUT failure to distinct notice categories', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tmpDir = makeTempDir('zen-upload-cats-');
    const filePath = path.join(tmpDir, 'trace.zip');
    fs.writeFileSync(filePath, 'dummy');

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://api.example.test',
      timeoutMs: 100,
      uploadTimeoutMs: 2_000,
    });
    const upload = (
      store as unknown as {
        uploadAttachmentFile: (
          runId: string,
          item: {
            file: string;
            title: string;
            project?: string;
            name: string;
            contentType?: string;
            absPath: string;
            size: number;
          }
        ) => Promise<{ ok: true; s3Key: string } | { ok: false; notice: Record<string, unknown> }>;
      }
    ).uploadAttachmentFile.bind(store);
    const baseItem = {
      file: 'a.spec.ts',
      title: 'checks errors',
      project: 'chromium',
      name: 'trace.zip',
      contentType: 'application/zip',
      absPath: filePath,
      size: 5,
    };

    // ENOENT during stat
    expect(
      await upload('run-1', { ...baseItem, absPath: path.join(tmpDir, 'gone.zip') })
    ).toMatchObject({
      ok: false,
      notice: { severity: 'warning', category: 'missing-file' },
    });

    // presign 500 with huge non-JSON error body is truncated
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(`<html>${'x'.repeat(500)}</html>`, {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      })
    );
    const htmlRejection = await upload('run-1', baseItem);
    expect(htmlRejection).toMatchObject({
      ok: false,
      notice: { severity: 'error', category: 'presign-rejected' },
    });
    const htmlReason = (htmlRejection as { ok: false; notice: { reason: string } }).notice.reason;
    expect(htmlReason.length).toBeLessThan(260);
    expect(htmlReason).toContain('...');

    // presign 500
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'storage down' }), { status: 500 })
    );
    expect(await upload('run-1', baseItem)).toMatchObject({
      ok: false,
      notice: {
        severity: 'error',
        category: 'presign-rejected',
        reason: expect.stringContaining('storage down'),
      },
    });

    // presign invalid JSON
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('not json', { status: 200, headers: { 'Content-Type': 'application/json' } })
    );
    expect(await upload('run-1', baseItem)).toMatchObject({
      ok: false,
      notice: { severity: 'error', category: 'presign-malformed' },
    });

    // presign missing uploadUrl/key
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({}), { status: 200 })
    );
    expect(await upload('run-1', baseItem)).toMatchObject({
      ok: false,
      notice: { severity: 'error', category: 'presign-malformed' },
    });

    // presign timeout -> network-error
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })
    );
    expect(await upload('run-1', baseItem)).toMatchObject({
      ok: false,
      notice: { severity: 'error', category: 'network-error' },
    });

    // PUT non-OK -> upload-failed
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadUrl: 'https://s3.example.test/put', s3Key: 'k1' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('forbidden', { status: 403 }));
    expect(await upload('run-1', baseItem)).toMatchObject({
      ok: false,
      notice: {
        severity: 'error',
        category: 'upload-failed',
        reason: 'upload returned HTTP 403',
      },
    });
  });

  test('saveRun sends notices/configWarnings/systemNotices, resets between calls, and getRunReport derives them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tmpDir = makeTempDir('zen-upload-payload-');
    const capturedPayloads: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/runs') && init?.method === 'POST') {
        capturedPayloads.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ success: true, runName: 'Run #1' }), { status: 201 });
      }
      if (url.includes('/api/v1/runs/run-with-notices')) {
        return new Response(
          JSON.stringify({
            run: {
              id: 'run-with-notices',
              runName: 'Run #1',
              projectName: 'Zen',
              startedAt: '2026-12-01T10:00:00.000Z',
              endedAt: '2026-12-01T10:01:00.000Z',
              runDurationMs: 1000,
              runSequentialDurationMs: null,
              runTotal: 1,
              runPassed: 1,
              runFailed: 0,
              runSkipped: 0,
              runTimedOut: 0,
              runInterrupted: 0,
              runWorkers: 1,
              runProjects: 1,
              gitBranch: null,
              gitCommit: null,
              gitCommitFull: null,
              configWarnings: ['Unknown config key "foo"'],
              systemNotices: ['Custom system notice'],
              notices: [
                {
                  severity: 'warning',
                  category: 'missing-file',
                  reason: 'file not found on disk',
                  attachment: { name: 'missing.png', testTitle: 'has missing file' },
                },
              ],
            },
            testCases: [],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://api.example.test',
      projectId: 'proj-1',
    });

    const baseOpts: WriteRunHistoryOptions = {
      startTime: '2026-12-01T10:00:00.000Z',
      endedAt: '2026-12-01T10:01:00.000Z',
      testRunName: 'Run #1',
      projectName: 'Zen',
      outputDir: tmpDir,
      summary: {
        total: 1,
        passed: 1,
        failed: 0,
        skipped: 0,
        timedOut: 0,
        startTime: '2026-12-01T10:00:00.000Z',
        endTime: '2026-12-01T10:01:00.000Z',
        duration: 1000,
        numberOfProjects: 1,
      },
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
              path: path.join(tmpDir, 'does-not-exist.png'),
            },
          ],
        },
      ],
      configWarnings: ['Unknown config key "foo"'],
      systemNotices: ['Custom system notice'],
    };

    await store.saveRun(baseOpts);
    expect(store.getLastSavedAttachmentNotices()).toHaveLength(1);
    expect(capturedPayloads[0]).toMatchObject({
      configWarnings: ['Unknown config key "foo"'],
      systemNotices: ['Custom system notice'],
      notices: [
        {
          severity: 'warning',
          category: 'missing-file',
          attachment: { name: 'missing.png', project: 'chromium' },
        },
      ],
    });

    // Reusing the same store instance must reset lastSaveNotices.
    await store.saveRun({
      ...baseOpts,
      testCases: [],
      configWarnings: undefined,
      systemNotices: undefined,
    });
    expect(store.getLastSavedAttachmentNotices()).toEqual([]);
    expect(capturedPayloads[1].notices).toEqual([]);

    const report = await store.getRunReport('run-with-notices');
    expect(report?.testRun.configWarnings).toEqual(['Unknown config key "foo"']);
    expect(report?.testRun.attachmentNotices).toHaveLength(1);
    expect(report?.testRun.systemNotices).toEqual([
      'Custom system notice',
      'warning:Skipped 1 attachment during remote upload: missing.png (file not found on disk, test "has missing file").',
    ]);
  });

  test('getRunReport preserves executorName and executorEmail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              run: {
                id: 'run-exec',
                runName: 'Executor Run',
                projectName: 'Acme',
                executorName: 'Alice Dev',
                executorEmail: 'alice@example.com',
                startedAt: '2026-12-01T00:00:00.000Z',
                endedAt: '2026-12-01T00:01:00.000Z',
                runDurationMs: 60000,
                runSequentialDurationMs: 60000,
                runTotal: 1,
                runPassed: 1,
                runFailed: 0,
                runSkipped: 0,
                runTimedOut: 0,
                runInterrupted: 0,
                runWorkers: 1,
                runProjects: 1,
                gitBranch: 'main',
                gitCommit: 'abc',
                gitCommitFull: 'abcdef',
              },
              testCases: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://zen.example.com',
      apiKey: 'test-key',
    });
    const report = await store.getRunReport('run-exec');
    expect(report?.testRun.executorName).toBe('Alice Dev');
    expect(report?.testRun.executorEmail).toBe('alice@example.com');
  });

  test('forwards sections query parameter in getHistoryData and getHistoryAnalytics', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        urls.push(String(url));
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            windowSize: 5,
            runs: [],
            flaky: [],
            regressions: [],
            slowest: [],
            files: [],
            tests: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://zen.example.com',
      apiKey: 'test-key',
    });
    await store.getHistoryData({ windowSize: 5, sections: ['runs', 'project_trends'] });
    await store.getHistoryAnalytics(5, {}, ['flaky']);
    expect(urls[0]).toContain('sections=runs');
    expect(urls[1]).toContain('sections=flaky');
  });

  test('normalizes omitted unrequested sections to [] and warns on X-Zen-Truncated', async () => {
    const validFileRow = {
      run_id: 'r1',
      started_at: '2026-01-01T00:00:00.000Z',
      file: 'a.spec.ts',
      project: 'chromium',
      total: 1,
      passed: 1,
      flaky: 0,
      failed: 0,
      timed_out: 0,
      interrupted: 0,
      skipped: 0,
      avg_duration_ms: 120.5,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              schemaVersion: 1,
              windowSize: 5,
              files: [validFileRow],
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                'X-Zen-Truncated': 'files',
              },
            }
          )
      )
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const store = new RemoteHistoryStore({
        mode: 'remote',
        serverUrl: 'https://zen.example.com',
        apiKey: 'test-key',
      });
      const data = await store.getHistoryData({ windowSize: 5, sections: ['files'] });
      expect(data.runs).toEqual([]);
      expect(data.flaky).toEqual([]);
      expect(data.regressions).toEqual([]);
      expect(data.slowest).toEqual([]);
      expect(data.files).toEqual([validFileRow]);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('truncated (files)'));

      // Missing a *requested* section must still throw invalid-response.
      await expect(store.getHistoryAnalytics(5, {}, ['runs'])).rejects.toMatchObject({
        kind: 'invalid-response',
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('rejects legacy compact and malformed files rows with invalid-response', async () => {
    const validRow = {
      run_id: 'r1',
      started_at: '2026-01-01T00:00:00.000Z',
      file: 'a.spec.ts',
      project: 'chromium',
      total: 2,
      passed: 2,
      flaky: 0,
      failed: 0,
      timed_out: 0,
      interrupted: 0,
      skipped: 0,
      avg_duration_ms: null,
    };
    const invalidCases: unknown[][] = [
      [{ file: 'a.spec.ts', run_count: 1, test_count: 2, fail_count: 0 }],
      [null],
      [{ ...validRow, started_at: 'not-a-date' }],
      [{ ...validRow, flaky: undefined }],
      [{ ...validRow, total: -5 }],
      [{ ...validRow, passed: 1.5 }],
      [{ ...validRow, avg_duration_ms: 'fast' }],
      [{ ...validRow, avg_duration_ms: -1 }],
    ];
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://zen.example.com',
      apiKey: 'test-key',
    });

    for (const files of invalidCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                windowSize: 5,
                runs: [],
                flaky: [],
                regressions: [],
                slowest: [],
                files,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
        )
      );
      await expect(store.getHistoryAnalytics(5, {}, ['files'])).rejects.toMatchObject({
        kind: 'invalid-response',
      });
    }
  });

  test('accepts valid flaky rows and rejects legacy flaky_runs or malformed flaky rows with invalid-response', async () => {
    const validFlakyRow = {
      suite: 'Authentication',
      file: 'auth.spec.ts',
      title: 'logs in with valid credentials',
      project: 'chromium',
      failed_runs: 1,
      passed_runs: 9,
      recovered_by_retry: 2,
      total_runs: 10,
      last_flaky_at: '2026-11-04T17:00:00.000Z',
      last_seen_at: '2026-11-04T17:00:00.000Z',
    };
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://zen.example.com',
      apiKey: 'test-key',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              schemaVersion: 1,
              windowSize: 5,
              flaky: [
                validFlakyRow,
                { ...validFlakyRow, last_flaky_at: null, last_seen_at: undefined },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    const validData = await store.getHistoryData({ windowSize: 5, sections: ['flaky'] });
    expect(validData.flaky).toHaveLength(2);
    expect(validData.flaky[0]).toEqual(validFlakyRow);

    const legacyRow = {
      suite: 'Authentication',
      file: 'auth.spec.ts',
      title: 'logs in with valid credentials',
      project: 'chromium',
      failed_runs: 1,
      passed_runs: 9,
      flaky_runs: 2,
      total_runs: 10,
      last_flaky_at: '2026-11-04T17:00:00.000Z',
    };
    const invalidCases: unknown[][] = [
      [null],
      [[validFlakyRow]],
      [legacyRow],
      [{ ...validFlakyRow, suite: null }],
      [{ ...validFlakyRow, project: null }],
      [{ ...validFlakyRow, recovered_by_retry: undefined }],
      [{ ...validFlakyRow, recovered_by_retry: -1 }],
      [{ ...validFlakyRow, failed_runs: 1.5 }],
      [{ ...validFlakyRow, last_flaky_at: 'not-a-date' }],
      [{ ...validFlakyRow, last_seen_at: 12345 }],
    ];

    for (const flaky of invalidCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                schemaVersion: 1,
                windowSize: 5,
                runs: [],
                flaky,
                regressions: [],
                slowest: [],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
        )
      );
      await expect(store.getHistoryAnalytics(5, {}, ['flaky'])).rejects.toMatchObject({
        kind: 'invalid-response',
      });
    }
  });

  test('validates project_trends-only sections and rejects present-but-non-array unrequested core fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            windowSize: 5,
            project_trends: [],
            flaky: [],
            regressions: [],
            slowest: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
    const store = new RemoteHistoryStore({
      mode: 'remote',
      serverUrl: 'https://zen.example.com',
      apiKey: 'test-key',
    });

    // project_trends maps to required core field `runs`, so omitting `runs` throws invalid-response.
    await expect(
      store.getHistoryData({ windowSize: 5, sections: ['project_trends'] })
    ).rejects.toMatchObject({ kind: 'invalid-response' });

    // When `runs` is present, project_trends-only succeeds and leaves omitted optional fields undefined.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            windowSize: 5,
            runs: [],
            project_trends: [{ project: 'chromium' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
    const ptData = await store.getHistoryData({ windowSize: 5, sections: ['project_trends'] });
    expect(ptData.runs).toEqual([]);
    expect(ptData.flaky).toEqual([]);
    expect(ptData.files).toBeUndefined();
    expect(ptData.project_trends).toEqual([{ project: 'chromium' }]);

    // A present-but-non-array *unrequested* core field must still throw invalid-response.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            windowSize: 5,
            runs: [],
            flaky: 'not-an-array',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
    await expect(store.getHistoryData({ windowSize: 5, sections: ['runs'] })).rejects.toMatchObject(
      {
        kind: 'invalid-response',
      }
    );
  });
});

test.describe('RemoteHistoryStore runId resolution', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('prefers the explicit runId option over environment variables', () => {
    vi.stubEnv('ZEN_REPORTER_RUN_ID', 'env-run');
    vi.stubEnv('GITHUB_RUN_ID', 'ci-run');
    const store = new RemoteHistoryStore({ mode: 'remote', runId: 'option-run' });
    expect(store.runId).toBe('option-run');
  });

  test('falls back to ZEN_REPORTER_RUN_ID before GITHUB_RUN_ID', () => {
    vi.stubEnv('ZEN_REPORTER_RUN_ID', 'env-run');
    vi.stubEnv('GITHUB_RUN_ID', 'ci-run');
    const store = new RemoteHistoryStore({ mode: 'remote' });
    expect(store.runId).toBe('env-run');
  });

  test('falls back to GITHUB_RUN_ID when no explicit run id is configured', () => {
    vi.stubEnv('ZEN_REPORTER_RUN_ID', '');
    vi.stubEnv('GITHUB_RUN_ID', 'ci-run');
    const store = new RemoteHistoryStore({ mode: 'remote' });
    expect(store.runId).toBe('ci-run');
  });

  test('leaves runId undefined when no run id source is available', () => {
    const savedZen = process.env.ZEN_REPORTER_RUN_ID;
    const savedGithub = process.env.GITHUB_RUN_ID;
    delete process.env.ZEN_REPORTER_RUN_ID;
    delete process.env.GITHUB_RUN_ID;
    try {
      expect(new RemoteHistoryStore({ mode: 'remote' }).runId).toBeUndefined();
    } finally {
      if (savedZen !== undefined) process.env.ZEN_REPORTER_RUN_ID = savedZen;
      if (savedGithub !== undefined) process.env.GITHUB_RUN_ID = savedGithub;
    }
  });
});
