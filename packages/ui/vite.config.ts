import react from '@vitejs/plugin-react';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, resolve, sep } from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import license from 'rollup-plugin-license';
import { isPathContained } from '@zen-reports/zen-core';
import type { TestCase, TestSuite } from '@zen-reports/zen-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Monorepo root is two levels up from packages/ui
const MONOREPO_ROOT = resolve(__dirname, '../..');

// Default report output directory (e.g. <root>/packages/reporter-playwright/zen-report)
const REPORT_DIR = resolve(
  MONOREPO_ROOT,
  process.env.ZEN_REPORT_DIR ||
    process.env.ZEN_REPORT_OUTPUT ||
    process.env.PW_REPORTER_OUTPUT ||
    'packages/reporter-playwright/zen-report'
);

// Dev server middleware that serves report.json, history.json, zen-config.json, attachments, and historical run APIs during `npm run dev`
const serveReportAssets: Plugin = {
  name: 'serve-report-assets',
  configureServer(server) {
    server.middlewares.use('/api/runs', async (req, res, next) => {
      if (!req.url || req.method !== 'GET') return next();

      // Parse once so query strings (e.g. /?projectId=foo) are honored on the
      // collection route instead of being mistaken for a run id.
      const url = new URL(req.url, 'http://localhost');

      try {
        const { SqliteHistoryStore } = await import('@zen-reports/zen-runtime');
        const dbPath = resolve(REPORT_DIR, 'history.db');
        if (!existsSync(dbPath)) {
          res.statusCode = 404;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'history.db not found' }));
          return;
        }

        const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
        try {
          // Route: /api/runs (empty or "/")
          if (url.pathname === '' || url.pathname === '/') {
            const searchParams = url.searchParams;
            const parsedWindowSize = Number.parseInt(searchParams.get('windowSize') || '', 10);
            const windowSize =
              Number.isFinite(parsedWindowSize) && parsedWindowSize > 0
                ? parsedWindowSize
                : undefined;
            const history = await store.getHistoryData({
              windowSize,
              filters: {
                projectId: searchParams.get('projectId') || undefined,
                executionEnvironment: searchParams.get('executionEnvironment') || undefined,
                testEnvironment: searchParams.get('testEnvironment') || undefined,
              },
            });
            res.statusCode = 200;
            res.setHeader('content-type', 'application/json; charset=utf-8');
            // Full filtered HistoryData; `runs` stays a top-level field for existing callers.
            res.end(JSON.stringify(history));
            return;
          }

          // Route: /api/runs/:runId
          const runId = decodeURIComponent(url.pathname.replace(/^\//, ''));
          const runReport = await store.getRunReport(runId);

          if (!runReport) {
            res.statusCode = 404;
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: `Run "${runId}" not found` }));
            return;
          }

          res.statusCode = 200;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(runReport));
        } finally {
          // Always release the SQLite handle, even when a query throws.
          await store.close();
        }
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: String((err as Error)?.message || err) }));
      }
    });

    server.middlewares.use('/api/tests', async (req, res, next) => {
      if (!req.url || req.method !== 'GET') return next();

      try {
        const { SqliteHistoryStore } = await import('@zen-reports/zen-runtime');
        const dbPath = resolve(REPORT_DIR, 'history.db');
        if (!existsSync(dbPath)) {
          res.statusCode = 404;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'history.db not found' }));
          return;
        }

        const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
        const parts = req.url.replace(/^\//, '').split('/');
        const runId = decodeURIComponent(parts[0] || '');
        const testId = decodeURIComponent(parts.slice(1).join('/'));

        let runReport: Awaited<ReturnType<typeof store.getRunReport>>;
        try {
          runReport = await store.getRunReport(runId);
        } finally {
          // Always release the SQLite handle, even when the query throws.
          await store.close();
        }

        if (!runReport) {
          res.statusCode = 404;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: `Run "${runId}" not found` }));
          return;
        }

        let foundCase: TestCase | null = null;
        const searchSuites = (suites: TestSuite[]) => {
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

        const matchedCase = foundCase as TestCase | null;
        if (!matchedCase) {
          res.statusCode = 404;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: `Test "${testId}" not found in run "${runId}"` }));
          return;
        }

        res.statusCode = 200;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            steps: matchedCase.steps || [],
            errors: matchedCase.errors || [],
            stdout: matchedCase.stdout || [],
            stderr: matchedCase.stderr || [],
            attachments: matchedCase.attachments || [],
            failedAttempts: matchedCase.failedAttempts || [],
            attempts: matchedCase.attempts,
          })
        );
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: String((err as Error)?.message || err) }));
      }
    });

    // Serves the resolved project Zen config (zen.config.ts/.js) so the
    // Config Generator can reflect the active configuration even
    // when no report has been generated yet (no runs, missing outputDir). The config file
    // lives in the project directory (parent of REPORT_DIR).
    server.middlewares.use('/zen-config.json', async (_req, res, next) => {
      try {
        const { loadZenConfig } = await import('@zen-reports/zen-runtime');
        const projectDir = dirname(REPORT_DIR);
        const config = loadZenConfig(projectDir, projectDir);
        if (!config) return next();
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(config));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: String((err as Error)?.message || err) }));
      }
    });

    server.middlewares.use('/report.json', (_req, res, next) => {
      const file = resolve(REPORT_DIR, 'report.json');
      if (!existsSync(file)) return next();
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(readFileSync(file));
    });

    server.middlewares.use('/history.json', (_req, res, next) => {
      const file = resolve(REPORT_DIR, 'history.json');
      if (!existsSync(file)) return next();
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(readFileSync(file));
    });

    server.middlewares.use('/attachments', (req, res, next) => {
      if (!req.url) return next();
      const attachmentsDir = resolve(REPORT_DIR, 'attachments');
      // Strip the query string and decode percent-escapes (e.g. %20 in file names).
      const rawFilename = req.url.replace(/^\//, '').split('?')[0];
      let filename: string;
      try {
        filename = decodeURIComponent(rawFilename);
      } catch {
        res.statusCode = 400;
        res.end('Bad request');
        return;
      }
      const file = resolve(attachmentsDir, filename);
      // Reject traversal or absolute paths that escape the attachments directory
      // (req.url is attacker-controlled on a shared dev server).
      if (!isPathContained(file, attachmentsDir, sep)) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      // Serve regular files only: directories and missing paths fall through.
      const stats = statSync(file, { throwIfNoEntry: false });
      if (!stats?.isFile()) return next();
      res.statusCode = 200;
      res.end(readFileSync(file));
    });
  },
};

let cachedFaviconDataUri: string | null = null;

const inlineFavicon: Plugin = {
  name: 'inline-favicon',
  transformIndexHtml: {
    order: 'pre',
    /**
     * Replaces the favicon link in index.html with a cached base64 data URI.
     *
     * @param html - The raw HTML string for index.html.
     * @returns The transformed HTML string with the inlined favicon.
     */
    handler(html) {
      if (cachedFaviconDataUri === null) {
        const faviconPath = resolve(__dirname, 'src/assets/favicon.svg');
        cachedFaviconDataUri = existsSync(faviconPath)
          ? `data:image/svg+xml;base64,${readFileSync(faviconPath).toString('base64')}`
          : '';
      }
      if (!cachedFaviconDataUri) return html;
      return html.replace('href="/src/assets/favicon.svg"', `href="${cachedFaviconDataUri}"`);
    },
  },
};

export default defineConfig({
  plugins: [
    inlineFavicon,
    react(),
    serveReportAssets,
    viteSingleFile({
      useRecommendedBuildConfig: true,
      removeViteModuleLoader: true,
    }),
    license({
      thirdParty: {
        output: {
          file: resolve(__dirname, 'dist/THIRD_PARTY_LICENSES.txt'),
        },
      },
    }),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      '@zen-reports/zen-reporter-playwright': resolve(
        __dirname,
        '../reporter-playwright/src/lib/reporter.ts'
      ),
    },
  },
  build: {
    target: 'esnext',
    assetsInlineLimit: 100000000,
    chunkSizeWarningLimit: 100000000,
    cssCodeSplit: false,
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      external: ['readline', 'path'],
    },
  },
});
