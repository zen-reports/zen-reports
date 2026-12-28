import { spawn } from 'child_process';
import { createReadStream, existsSync, statSync, writeFileSync } from 'fs';
import { createServer } from 'http';
import { extname, join, normalize, relative, resolve } from 'path';
import { createInterface } from 'readline/promises';
import { RemoteHistoryStore, SqliteHistoryStore } from '../../dist/index.js';
import {
  checkDatabaseSizeWarning,
  getReportOutputDir,
  loadZenConfig,
  missingCredentialsClause,
  readResolvedZenConfig,
  resolveRemoteBrowseOnce,
} from './common.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

/**
 * Launches default system web browser to open the specified report URL.
 *
 * @param {string} url - Local server HTTP URL to open.
 */
function openBrowser(url) {
  try {
    let child;
    if (process.platform === 'darwin') {
      child = spawn('open', [url], { stdio: 'ignore', detached: true });
    } else if (process.platform === 'win32') {
      child = spawn('cmd.exe', ['/c', 'start', '""', url], {
        stdio: 'ignore',
        detached: true,
        windowsVerbatimArguments: true,
      });
    } else {
      child = spawn('xdg-open', [url], { stdio: 'ignore', detached: true });
    }
    child.on('error', () => {});
    child.unref();
  } catch {
    /* ignore browser launch errors */
  }
}

/**
 * Parses history query filters from the search parameters of an incoming report-server request.
 *
 * @param {URLSearchParams} searchParams - Query parameters of the request URL.
 * @returns {{ windowSize: number | undefined, filters: { projectId?: string, executionEnvironment?: string, testEnvironment?: string } }} Parsed window size and filter options for `getHistoryData`.
 */
export function parseHistoryQueryFilters(searchParams) {
  const parsedWindowSize = Number.parseInt(searchParams.get('windowSize') || '', 10);
  const windowSize =
    Number.isFinite(parsedWindowSize) && parsedWindowSize > 0 ? parsedWindowSize : undefined;

  return {
    windowSize,
    filters: {
      projectId: searchParams.get('projectId')?.trim() || undefined,
      executionEnvironment: searchParams.get('executionEnvironment')?.trim() || undefined,
      testEnvironment: searchParams.get('testEnvironment')?.trim() || undefined,
    },
  };
}

/**
 * Builds the local-fallback history note shown when `--remote` was requested but
 * one or more required remote credentials could not be resolved.
 *
 * @param {string[]} missing - Human-readable names of the required values that are missing (for example `['server URL', 'API key']`).
 * @returns {string} The history note explaining the fallback to local history and how to supply the missing values.
 */
function buildRemoteFallbackNote(missing) {
  return `History: local (warning: --remote specified, but ${missingCredentialsClause(missing)} — falling back to local history. Set the ZEN_SERVER_URL / ZEN_SERVER_API_KEY environment variables, pass --server-url / --api-key, or run from a directory whose Zen config defines history.serverUrl / history.apiKey.)`;
}

/**
 * Prompts the user in an interactive terminal to select a project from multiple available projects.
 *
 * @param {Array<{ projectId: string, projectName: string, runCount: number }>} projects - Available remote projects.
 * @returns {Promise<string>} The selected `projectId`.
 */
export async function promptProjectSelection(projects) {
  console.log('\nMultiple projects found:');
  projects.forEach((project, idx) => {
    console.log(
      `  ${idx + 1}) ${project.projectName} (${project.projectId}) - ${project.runCount} runs`
    );
  });

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`Select a project [1-${projects.length}] (default: 1): `);
    const trimmed = answer.trim();
    const index = trimmed ? Number.parseInt(trimmed, 10) - 1 : 0;
    if (Number.isInteger(index) && index >= 0 && index < projects.length) {
      return projects[index].projectId;
    }
    console.log(`Invalid selection "${trimmed}", defaulting to ${projects[0].projectName}.`);
    return projects[0].projectId;
  } finally {
    rl.close();
  }
}

/**
 * Serves and displays the generated HTML report using an internal Node.js static server bound to 127.0.0.1.
 *
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @returns {Promise<void>}
 */
export async function handleShow(cwd = process.cwd()) {
  const outputDir = getReportOutputDir();
  const reportDir = resolve(cwd, outputDir);
  const indexPath = join(reportDir, 'index.html');

  if (!existsSync(indexPath)) {
    throw new Error(
      `Report file not found at "${outputDir}/index.html".\n  Make sure you have run your tests first.`
    );
  }

  const dbPath = join(reportDir, 'history.db');
  let historyStore = null;
  let remoteHistoryError = null;
  let remoteHistoryPromise = null;
  const useRemote = process.argv.includes('--remote');
  let historyNote = '';

  let initialProjectId;
  if (useRemote) {
    // Credential flags (--server-url/--api-key/--project-id) override env vars and Zen config.
    const { remoteConfig, missing } = resolveRemoteBrowseOnce(process.argv, cwd, outputDir);
    if (remoteConfig) {
      historyStore = new RemoteHistoryStore({
        ...remoteConfig,
        outputDir,
      });
      initialProjectId = remoteConfig.projectId || undefined;
      if (!initialProjectId) {
        try {
          const projects = await historyStore.getProjects();
          if (projects.length > 1 && process.stdin.isTTY && process.stdout.isTTY) {
            initialProjectId = await promptProjectSelection(projects);
          } else if (projects.length === 1) {
            initialProjectId = projects[0].projectId;
          }
        } catch {
          // ignore — project discovery is optional
        }
      }
      historyNote = `History: remote (${remoteConfig.serverUrl})`;
      remoteHistoryPromise = historyStore
        .getHistoryData(initialProjectId ? { filters: { projectId: initialProjectId } } : undefined)
        .then((remoteHistory) => {
          remoteHistoryError = null;
          writeFileSync(join(reportDir, 'history.json'), JSON.stringify(remoteHistory, null, 2));
        })
        .catch((err) => {
          if (err?.status === 400 || err?.status === 403 || err?.status === 401) {
            remoteHistoryError = { status: err.status, message: err.message };
            console.warn(`[zen-reports] ${err.message}`);
          }
        });
    } else {
      historyNote = buildRemoteFallbackNote(missing);
    }
  }

  if (!historyStore && existsSync(dbPath)) {
    checkDatabaseSizeWarning(outputDir, cwd);
    try {
      historyStore = new SqliteHistoryStore({ dbPath, autoMigrate: false });
    } catch {
      /* ignore db init error */
    }
  }

  if (!historyNote) {
    const resolvedConfig = readResolvedZenConfig(cwd, outputDir);
    if (resolvedConfig?.history?.mode === 'remote') {
      historyNote =
        'History: local (last run used remote mode — run with --remote to browse remote runs)';
    } else if (historyStore) {
      historyNote = 'History: local (history.db)';
    } else {
      historyNote = 'History: none (no local history.db)';
    }
  }

  const server = createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    // Serves the project Zen config (zen.config.ts/.js) so the Config
    // Generator can reflect the active configuration even when no report has
    // been generated yet (no runs, missing outputDir).
    if (pathname === '/zen-config.json') {
      try {
        const zenConfig = loadZenConfig(cwd, cwd);
        if (!zenConfig) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              error: 'No Zen config file found (zen.config.ts/.js)',
            })
          );
          return;
        }
        const sanitizedConfig =
          zenConfig?.history?.apiKey !== undefined
            ? { ...zenConfig, history: { ...zenConfig.history, apiKey: '***' } }
            : zenConfig;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(sanitizedConfig));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error?.message || String(error) }));
      }
      return;
    }

    if (pathname === '/history.json' && req.method === 'GET') {
      if (remoteHistoryPromise) {
        await remoteHistoryPromise;
      }
      if (remoteHistoryError) {
        res.writeHead(remoteHistoryError.status, {
          'Content-Type': 'application/json; charset=utf-8',
        });
        res.end(JSON.stringify({ error: remoteHistoryError.message }));
        return;
      }
    }

    // API Routes for Multi-Run Browsing
    if (pathname.startsWith('/api/')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');

      if (!historyStore) {
        res.writeHead(503);
        res.end(JSON.stringify({ error: 'History database not available' }));
        return;
      }

      // Route: /api/projects - project discovery for the dashboard project selector.
      // Mirrors the remote GET /api/v1/projects response shape ({ data: [...] }).
      if (pathname === '/api/projects' && req.method === 'GET') {
        try {
          const projects = await historyStore.getProjects();
          res.writeHead(200);
          res.end(JSON.stringify({ data: projects }));
        } catch (e) {
          const statusCode = e?.status === 400 || e?.status === 403 ? e.status : 500;
          res.writeHead(statusCode);
          res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
      }

      if (pathname === '/api/runs' && req.method === 'GET') {
        try {
          const { windowSize, filters } = parseHistoryQueryFilters(urlObj.searchParams);
          const history = await historyStore.getHistoryData({ windowSize, filters });
          res.writeHead(200);
          // Returns the full filtered HistoryData (runs, trends, slowest, regressions).
          // `runs` remains a top-level field, so callers reading `.runs` are unaffected.
          res.end(JSON.stringify(history));
        } catch (e) {
          const statusCode = e?.status === 400 || e?.status === 403 ? e.status : 500;
          res.writeHead(statusCode);
          res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
      }

      const runMatch = pathname.match(/^\/api\/runs\/([^/]+)$/);
      if (runMatch && req.method === 'GET') {
        const runId = decodeURIComponent(runMatch[1]);
        try {
          const runReport = await historyStore.getRunReport(runId);
          if (!runReport) {
            res.writeHead(404);
            res.end(JSON.stringify({ error: `Run "${runId}" not found` }));
            return;
          }
          res.writeHead(200);
          res.end(JSON.stringify(runReport));
        } catch (e) {
          const statusCode = e?.status === 400 || e?.status === 403 ? e.status : 500;
          res.writeHead(statusCode);
          res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
      }

      // Route: /api/runs/:runId/tests/:testId
      // Accepts both the local `/api/runs/...` form and the `/api/v1/runs/...` form the
      // dashboard actually requests, so test detail deep-dives resolve under `zr show`.
      const testMatch = pathname.match(/^\/api\/(?:v1\/)?runs\/([^/]+)\/tests\/([^/]+)$/);
      if (testMatch && req.method === 'GET') {
        const runId = decodeURIComponent(testMatch[1]);
        const testId = decodeURIComponent(testMatch[2]);
        try {
          const runReport = await historyStore.getRunReport(runId);
          if (!runReport) {
            res.writeHead(404);
            res.end(JSON.stringify({ error: `Run "${runId}" not found` }));
            return;
          }

          // Find the test case across suites
          let foundCase = null;
          const searchSuites = (suites) => {
            for (const s of suites || []) {
              for (const c of s.cases || []) {
                if (c.title === testId || `${runId}::${c.fileName}::${c.title}` === testId) {
                  foundCase = c;
                  return;
                }
              }
              if (s.subSuites) searchSuites(s.subSuites);
            }
          };
          searchSuites(runReport.testRun.suites);

          if (!foundCase) {
            res.writeHead(404);
            res.end(JSON.stringify({ error: `Test "${testId}" not found in run "${runId}"` }));
            return;
          }

          res.writeHead(200);
          res.end(
            JSON.stringify({
              steps: foundCase.steps || [],
              errors: foundCase.errors || [],
              stdout: foundCase.stdout || [],
              stderr: foundCase.stderr || [],
              attachments: foundCase.attachments || [],
            })
          );
        } catch (e) {
          const statusCode = e?.status === 400 || e?.status === 403 ? e.status : 500;
          res.writeHead(statusCode);
          res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
      }

      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not Found' }));
      return;
    }

    const rawPath = decodeURIComponent(pathname);
    const safePath = normalize(rawPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = resolve(reportDir, safePath.startsWith('/') ? safePath.slice(1) : safePath);

    const rel = relative(reportDir, filePath);
    if (rel.startsWith('..') || resolve(reportDir, rel) !== filePath) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }

    if (existsSync(filePath) && statSync(filePath).isDirectory()) {
      filePath = join(filePath, 'index.html');
    }

    if (!existsSync(filePath)) {
      filePath = indexPath;
    }

    const ext = extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    try {
      const stream = createReadStream(filePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache',
      });
      stream.pipe(res);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Server Error');
    }
  });

  const preferredPort = parseInt(process.env.PORT || '9323', 10);
  const host = '127.0.0.1';

  const startServer = (port) => {
    server.removeAllListeners('listening');

    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        startServer(port + 1);
      } else {
        console.error('✗ Failed to start report server:', err.message || err);
        process.exitCode = 1;
      }
    });

    server.listen(port, host, () => {
      const url = initialProjectId
        ? `http://${host}:${port}?projectId=${encodeURIComponent(initialProjectId)}`
        : `http://${host}:${port}`;
      console.log(`Serving HTML report at ${url}`);
      console.log(historyNote);
      console.log('Press Ctrl+C to quit.');
      openBrowser(url);
    });
  };

  startServer(preferredPort);
}
