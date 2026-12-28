import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import {
  getShowReportCommand as sharedGetShowReportCommand,
  maybeOpenReport as sharedMaybeOpenReport,
  pruneReportDataForSummary,
  RemoteHistoryStore,
  resolveHistoryDbPath,
  SqliteHistoryStore,
} from '@zen-reports/zen-runtime';
import { buildTerminalFooterHints } from '@zen-reports/zen-core';
import type { HistoryConfig, ReportData, ResultSummary } from '@zen-reports/zen-core';

/**
 * Configuration options needed for HTML report generation.
 */
export interface HtmlReportOptions {
  outputDir: string;
  packageManager: string;
  enableHistory: 'auto' | boolean;
  singleSummaryFile?: boolean;
  openAutomatically: 'always' | 'never' | 'on-failure-only';
  history?: HistoryConfig;
  /** Target environment under test; treated as unset when omitted. */
  testEnvironment?: string;
}

/**
 * Generates `history.json` directly in-process via `@zen-reports/zen-runtime`
 * (SQLite or remote history store), avoiding a subprocess dependency on `@zen-reports/zen-cli`.
 *
 * @param outputDir - Report output directory path.
 * @param history - Optional history configuration for local windowSize or remote mode.
 * @returns Promise resolving once `history.json` has been updated or skipped.
 */
export async function refreshHistory(outputDir: string, history?: HistoryConfig): Promise<void> {
  try {
    let historyPayload: unknown = null;

    if (typeof history === 'object' && history !== null && history.mode === 'remote') {
      const store = new RemoteHistoryStore({ ...history, outputDir });
      try {
        historyPayload = await store.getHistoryData();
      } finally {
        await store.close();
      }
    } else {
      const resolvedOutDir = path.resolve(process.cwd(), outputDir);
      const dbPath = resolveHistoryDbPath(process.cwd(), resolvedOutDir, history);
      if (!fs.existsSync(dbPath)) {
        return;
      }

      const localHistoryOpts =
        typeof history === 'object' && history !== null && history.mode === 'local'
          ? history
          : undefined;
      const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
      try {
        historyPayload = await store.getHistoryData(
          localHistoryOpts?.windowSize !== undefined
            ? { windowSize: localHistoryOpts.windowSize }
            : undefined
        );
      } finally {
        await store.close();
      }
    }

    if (historyPayload) {
      const resolvedOutDir = path.resolve(process.cwd(), outputDir);
      fs.writeFileSync(
        path.join(resolvedOutDir, 'history.json'),
        JSON.stringify(historyPayload),
        'utf8'
      );
    }
  } catch {
    console.warn('History refresh skipped (keeping existing history data).');
  }
}

/**
 * Automatically opens the generated report using `zr show` if configured.
 *
 * @param options - HTML report options.
 * @param summary - Result summary containing passed/failed/timedOut/interrupted counts.
 * @returns Boolean indicating whether the report was opened automatically.
 */
export function maybeOpenReport(options: HtmlReportOptions, summary: ResultSummary): boolean {
  const hasFailure =
    (summary.failed || 0) > 0 || (summary.timedOut || 0) > 0 || (summary.interrupted || 0) > 0;

  return sharedMaybeOpenReport(options.openAutomatically, options.outputDir, hasFailure);
}

/**
 * Helper to construct the terminal command string for opening the generated report.
 *
 * @param pm - Optional package manager name (defaults to auto-detection).
 * @param cwd - Current working directory.
 * @param remote - Whether to include the `--remote` flag for remote history mode.
 * @returns Command string (e.g., `npx zr show` or `pnpm zr show --remote`).
 */
export function getShowReportCommand(
  pm?: string,
  cwd: string = process.cwd(),
  remote?: boolean
): string {
  return sharedGetShowReportCommand(pm, cwd, remote);
}

/**
 * Generates `index.html` (and optional `summary.html`) from template assets and JSON payloads.
 *
 * @param outputDir - Target output directory path.
 * @param reportData - Complete report data model payload.
 * @param summary - Result summary containing passed/failed/timedOut/interrupted counts.
 * @param options - HTML report options.
 * @returns Promise resolving once report generation completes.
 */
export async function generateHtmlReport(
  outputDir: string,
  reportData: ReportData,
  summary: ResultSummary,
  options: HtmlReportOptions
): Promise<void> {
  try {
    const pm = options.packageManager;
    const moduleFile =
      typeof __filename !== 'undefined' ? __filename : fileURLToPath(import.meta.url);
    const moduleDir = path.dirname(moduleFile);
    const packageRoot =
      moduleDir.endsWith(path.join('src', 'lib')) || moduleDir.endsWith('src/lib')
        ? path.resolve(moduleDir, '..', '..')
        : path.resolve(moduleDir, '..');

    const templatePath = path.join(packageRoot, 'dist', 'index.html');
    let templateContent: string | null = null;

    if (fs.existsSync(templatePath)) {
      try {
        templateContent = fs.readFileSync(templatePath, 'utf8');
      } catch {
        /* ignore */
      }
    }

    if (!templateContent) {
      console.error(
        `Zen Reports template not found at "${templatePath}". Ensure the package is properly built.`
      );
      return;
    }

    const safeData = JSON.stringify(reportData).replace(/</g, '\\u003c');
    const dataScript = `<script id="report-data" type="application/json">${safeData}</script>`;

    const cleanTemplate = templateContent
      .replace(/<script id="report-data" type="application\/json">[\s\S]*?<\/script>/, '')
      .replace(/<script id="history-data" type="application\/json">[\s\S]*?<\/script>/, '');

    const finalHtml = cleanTemplate.replace('</head>', `${dataScript}\n</head>`);

    const destHtml = path.join(outputDir, 'index.html');
    fs.writeFileSync(destHtml, finalHtml, 'utf8');

    console.log(`\n✓ Report generated: ${destHtml}`);

    if (options.enableHistory !== false) {
      await refreshHistory(outputDir, options.history);

      const dbPath = path.join(outputDir, 'history.db');
      const runsDir = path.join(outputDir, 'runs');
      if (fs.existsSync(dbPath) && fs.existsSync(runsDir)) {
        try {
          const jsonlFiles = fs.readdirSync(runsDir).filter((f) => f.endsWith('.jsonl'));
          if (jsonlFiles.length > 0) {
            console.log(
              `\x1b[33m💡\x1b[0m Note: Zen Reports is now using SQLite (${path.relative(process.cwd(), dbPath) || dbPath}) for historical data. Legacy JSONL files in "${path.relative(process.cwd(), runsDir) || runsDir}" can be safely removed, or run "${getShowReportCommand(pm).replace('show', 'history migrate --clean')}".\n`
            );
          }
        } catch {
          /* ignore error reading runsDir */
        }
      }
    }

    if (options.singleSummaryFile) {
      const summaryJsonPath = path.join(outputDir, 'summary.json');
      const summaryHtmlPath = path.join(outputDir, 'summary.html');
      const prunedSummaryData = pruneReportDataForSummary(reportData);
      fs.writeFileSync(summaryJsonPath, JSON.stringify(prunedSummaryData, null, 2), 'utf8');

      const safeSummaryData = JSON.stringify(prunedSummaryData).replace(/</g, '\\u003c');
      const summaryDataScript = `<script id="report-data" type="application/json">${safeSummaryData}</script>`;
      const summaryScript = `<script>window.__ZEN_SUMMARY_ONLY__ = true;</script>`;
      const summaryHtml = cleanTemplate.replace(
        '</head>',
        `${summaryDataScript}\n${summaryScript}\n</head>`
      );

      fs.writeFileSync(summaryHtmlPath, summaryHtml, 'utf8');
      console.log(`✓ Standalone Summary generated: ${summaryHtmlPath}`);
    }

    const openedAutomatically = maybeOpenReport(options, summary);
    const isRemote =
      typeof options.history === 'object' &&
      options.history !== null &&
      options.history.mode === 'remote';

    const footerHints = buildTerminalFooterHints(
      options.testEnvironment,
      openedAutomatically
        ? undefined
        : `💡 Run "${getShowReportCommand(pm, process.cwd(), isRemote)}" to view the report in web browser.`
    );

    if (openedAutomatically) {
      console.log(
        `\n✓ Report opened automatically in your web browser as per configuration.${footerHints.length === 0 ? '\n' : ''}`
      );
    }

    if (footerHints.length > 0) {
      console.log('\n' + footerHints.join('\n') + '\n');
    }
  } catch (err) {
    console.error('Report generation failed, keeping report.json:', err);
  }
}
