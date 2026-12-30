import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import pc from 'picocolors';
import {
  calculatePassRate,
  collectAllCases,
  computeFileStats,
  computePassRate,
  computeProjectStats,
  DEFAULT_TEST_ENVIRONMENT,
  formatDuration,
  generateExportFilename,
  getTestEnvironmentHint,
} from '@zen-reports/zen-core';
import {
  exportTableToCsv,
  getReportOutputDir,
  padCenter,
  printPaginatedTable,
  printTable,
  resolveRemoteHistoryConfig,
  resolveRemoteBrowseOnce,
  capitalizeFirst,
  missingCredentialsClause,
  stripControlChars,
} from './common.js';
import { parseNonNegativeInt } from './history/args.js';

/**
 * Column names for the per-project breakdown table.
 *
 * @type {string[]}
 */
const PROJECT_BREAKDOWN_COLUMNS = [
  'project',
  'total',
  'passed',
  'flaky',
  'failed',
  'timed_out',
  'interrupted',
  'skipped',
  'executed',
  'pass_rate',
  'total_duration_ms',
  'avg_duration_ms',
  'median_duration_ms',
  'p95_duration_ms',
  'min_duration_ms',
  'max_duration_ms',
  'unique_files',
];

/**
 * Column names for the per-spec-file breakdown table.
 *
 * @type {string[]}
 */
const FILE_BREAKDOWN_COLUMNS = [
  'file',
  'total',
  'passed',
  'flaky',
  'failed',
  'timed_out',
  'interrupted',
  'skipped',
  'pass_rate',
  'total_duration_ms',
  'avg_duration_ms',
];

/**
 * Column names for the interactive failed tests breakdown table.
 *
 * @type {string[]}
 */
const FAILED_TESTS_COLUMNS = ['project', 'file', 'title', 'status', 'duration_ms'];

/**
 * Recursively collects failed test cases from a suite hierarchy array into an output array.
 *
 * @param {object[]} suites - Suite hierarchy array.
 * @param {object[]} [failedCases=[]] - Output array accumulating failed test case objects.
 * @returns {object[]} Array of failed test case objects.
 */
function collectFailedCases(suites, failedCases = []) {
  if (!suites || !Array.isArray(suites)) return failedCases;
  for (const suite of suites) {
    if (suite.cases && Array.isArray(suite.cases)) {
      for (const tc of suite.cases) {
        if (tc.status === 'failed' || tc.status === 'timedOut' || tc.status === 'interrupted') {
          failedCases.push(tc);
        }
      }
    }
    if (suite.subSuites) {
      collectFailedCases(suite.subSuites, failedCases);
    }
  }
  return failedCases;
}

/**
 * Sanitizes a display value for Markdown output so it cannot break the surrounding
 * formatting: line breaks are flattened to spaces and backticks and pipes are replaced
 * with single quotes.
 *
 * @param {string} value - Raw value to sanitize.
 * @returns {string} Single-line value safe to embed in a code span or metadata part.
 */
function sanitizeMarkdownValue(value) {
  return String(value).replace(/\r?\n/g, ' ').replace(/[`|]/g, "'");
}

/**
 * Extracts normalized metadata and status table values shared between Markdown and
 * terminal run summaries.
 *
 * @param {object} reportData - The JSON report data object.
 * @returns {{ testRun: object, hasFailures: boolean, titleProject: string, titleRun: string, runScopeEntries: { label: string, value: string }[], executionEntries: { label: string, value: string, commit?: string }[], testEnvironmentHint: string | null, headers: string[], values: string[] }} Normalized summary view data.
 */
function extractSummaryView(reportData) {
  const testRun = reportData.testRun || {};
  const summary = testRun.summary || {};
  const total = summary.total || 0;
  const passed = summary.passed || 0;
  const flaky = summary.flaky || 0;
  const failed = summary.failed || 0;
  const timedOut = summary.timedOut || 0;
  const skipped = summary.skipped || 0;
  const interrupted = summary.interrupted || 0;
  const hasFailures = failed > 0 || timedOut > 0 || interrupted > 0;
  const statusStr = hasFailures ? 'FAILED' : 'PASSED';
  const passRate = `${computePassRate(summary)}%`;
  const durationStr = formatDuration(summary.duration || 0);

  const titleProject = testRun.projectName || 'Test Automation Project';
  const titleRun = testRun.testRunName || 'Test Run';

  const runScopeEntries = [];
  if (typeof summary.numberOfProjects === 'number' && summary.numberOfProjects > 0) {
    runScopeEntries.push({ label: 'Projects', value: String(summary.numberOfProjects) });
  }
  if (Array.isArray(testRun.suites) && testRun.suites.length > 0) {
    runScopeEntries.push({ label: 'Files', value: String(testRun.suites.length) });
  }
  runScopeEntries.push({
    label: 'Test Environment',
    value: summary.testEnvironment || DEFAULT_TEST_ENVIRONMENT,
  });
  if (testRun.executorName || testRun.executorEmail) {
    runScopeEntries.push({
      label: 'Executed by',
      value: testRun.executorName || testRun.executorEmail,
    });
  }

  const executionEntries = [];
  if (typeof summary.workers === 'number' && summary.workers > 0) {
    executionEntries.push({ label: 'Workers', value: String(summary.workers) });
  }
  if (summary.playwrightVersion) {
    executionEntries.push({ label: 'Playwright', value: `v${summary.playwrightVersion}` });
  } else if (summary.vitestVersion) {
    executionEntries.push({ label: 'Vitest', value: `v${summary.vitestVersion}` });
  }
  if (summary.osName) {
    executionEntries.push({ label: 'OS', value: summary.osName });
  }
  if (summary.gitBranch || summary.gitCommit) {
    if (summary.gitBranch && summary.gitCommit) {
      executionEntries.push({
        label: 'Branch',
        value: summary.gitBranch,
        commit: summary.gitCommit,
      });
    } else if (summary.gitBranch) {
      executionEntries.push({ label: 'Branch', value: summary.gitBranch });
    } else {
      executionEntries.push({ label: 'Commit', value: summary.gitCommit });
    }
  }

  const headers = [
    'Status',
    'Duration',
    'Pass Rate',
    'Total',
    'Passed',
    'Flaky',
    'Failed',
    'Timed Out',
    'Interrupted',
    'Skipped',
  ];
  const values = [
    statusStr,
    durationStr,
    passRate,
    String(total),
    String(passed),
    String(flaky),
    String(failed),
    String(timedOut),
    String(interrupted),
    String(skipped),
  ];

  return {
    testRun,
    hasFailures,
    titleProject,
    titleRun,
    runScopeEntries,
    executionEntries,
    testEnvironmentHint: getTestEnvironmentHint(summary.testEnvironment),
    headers,
    values,
  };
}

/**
 * Generates a GitHub-flavored Markdown summary string from processed report data, including run
 * environment metadata and failed tests.
 *
 * The summary opens with the run title, then a two-line metadata blockquote mirroring the
 * dashboard's Test Run Info strip ordering (run scope and environment first, then execution
 * details), followed by the status table and failed test list. When no `testEnvironment` is
 * configured, a 💡 hint line is appended below the metadata strip.
 *
 * @param {object} reportData - The JSON report data object.
 * @param {object} [options={}] - Formatting options.
 * @param {boolean} [options.includeFailedTests=true] - Whether to append the failed tests bullet list (capped at 15).
 * @returns {string} Formatted Markdown summary text.
 */
export function generateMarkdownSummaryFromReport(reportData, options = {}) {
  const { includeFailedTests = true } = options;
  const view = extractSummaryView(reportData);

  const titleProject = sanitizeMarkdownValue(view.titleProject);
  const titleRun = sanitizeMarkdownValue(view.titleRun);

  let md = `\n### 📊 Test Run Summary: ${titleProject} — ${titleRun}\n\n`;

  /**
   * Formats a single metadata entry as a GitHub-flavored Markdown snippet.
   *
   * @param {{ label: string, value: string, commit?: string }} entry - Metadata entry to render.
   * @returns {string} Formatted Markdown metadata fragment.
   */
  const formatMdPart = ({ label, value, commit }) => {
    if (commit) {
      return `**${label}:** \`${sanitizeMarkdownValue(value)}\` (\`${sanitizeMarkdownValue(commit)}\`)`;
    }
    return `**${label}:** \`${sanitizeMarkdownValue(value)}\``;
  };

  md += `> ${view.runScopeEntries.map(formatMdPart).join(' | ')}\n`;
  if (view.executionEntries.length > 0) {
    md += `> ${view.executionEntries.map(formatMdPart).join(' | ')}\n`;
  }
  if (view.testEnvironmentHint) {
    md += `> ${view.testEnvironmentHint}\n`;
  }
  md += '\n';

  const widths = view.headers.map((h, i) => Math.max(h.length, view.values[i].length, 3));
  const headerRow = `| ${view.headers.map((h, i) => padCenter(h, widths[i])).join(' | ')} |`;
  const sepRow = `| ${widths.map((w) => ':' + '-'.repeat(w - 2) + ':').join(' | ')} |`;
  const valueRow = `| ${view.values.map((v, i) => padCenter(v, widths[i])).join(' | ')} |`;

  md += `${headerRow}\n${sepRow}\n${valueRow}\n`;

  if (includeFailedTests) {
    const failedCases = collectFailedCases(view.testRun.suites);
    if (failedCases.length > 0) {
      md += `\n#### ❌ Failed Tests (${failedCases.length})\n`;

      const limit = 15;
      const displayed = failedCases.slice(0, limit);

      for (const tc of displayed) {
        const projectStr = tc.project && tc.project !== 'unknown' ? `**[${tc.project}]** ` : '';
        const fileStr = tc.fileName ? `\`${tc.fileName}\` › ` : '';

        md += `- ${projectStr}${fileStr}${tc.title}\n`;
      }

      if (failedCases.length > limit) {
        md += `- ... and ${failedCases.length - limit} more failed tests\n`;
      }
    }
  }

  return md;
}

/**
 * Prints a clean, styled terminal run summary (header, metadata lines, and Unicode box table)
 * without Markdown syntax, for interactive menu output.
 *
 * @param {object} reportData - The JSON report data object.
 * @returns {void}
 */
function printTerminalRunSummary(reportData) {
  const view = extractSummaryView(reportData);
  const titleProject = stripControlChars(String(view.titleProject));
  const titleRun = stripControlChars(String(view.titleRun));
  const title = `Test Run Summary: ${titleProject} — ${titleRun}`;
  /**
   * Formats a single metadata entry as a sanitized plain-text terminal fragment.
   *
   * @param {{ label: string, value: string, commit?: string }} entry - Metadata entry to render.
   * @returns {string} Sanitized terminal metadata fragment.
   */
  const formatEntry = ({ label, value, commit }) => {
    const cleanVal = stripControlChars(String(value));
    return commit
      ? `${label}: ${cleanVal} (${stripControlChars(String(commit))})`
      : `${label}: ${cleanVal}`;
  };
  console.log();
  console.log(pc.bold(pc.cyan(title)));
  console.log(pc.dim(view.runScopeEntries.map(formatEntry).join(' | ')));
  if (view.executionEntries.length > 0) {
    console.log(pc.dim(view.executionEntries.map(formatEntry).join(' | ')));
  }
  if (view.testEnvironmentHint) {
    console.log(pc.dim(stripControlChars(view.testEnvironmentHint)));
  }

  const widths = view.headers.map((h, i) => Math.max(h.length, view.values[i].length, 3));
  const top = `┌${widths.map((w) => '─'.repeat(w + 2)).join('┬')}┐`;
  const mid = `├${widths.map((w) => '─'.repeat(w + 2)).join('┼')}┤`;
  const bot = `└${widths.map((w) => '─'.repeat(w + 2)).join('┴')}┘`;
  const headerLine = `│ ${view.headers.map((h, i) => padCenter(h, widths[i])).join(' │ ')} │`;
  const coloredCells = view.values.map((v, i) => {
    const padded = padCenter(v, widths[i]);
    if (i === 0) {
      return view.hasFailures ? pc.red(padded) : pc.green(padded);
    }
    return padded;
  });
  const valueLine = `│ ${coloredCells.join(' │ ')} │`;

  console.log(`\n${top}\n${headerLine}\n${mid}\n${valueLine}\n${bot}\n`);
}

/**
 * Builds per-project breakdown rows for the current run using the same
 * aggregation logic as the HTML report (`computeProjectStats`).
 *
 * @param {object} reportData - The JSON report data object.
 * @returns {Record<string, unknown>[]} One row per project.
 */
export function buildProjectBreakdownRows(reportData) {
  const suites = reportData?.testRun?.suites || [];
  const allCases = collectAllCases(suites);

  return computeProjectStats(allCases).map((p) => ({
    project: p.name,
    total: p.total,
    passed: p.passed,
    flaky: p.flakyCount,
    failed: p.failed,
    timed_out: p.timedOut,
    interrupted: p.interrupted,
    skipped: p.skipped,
    executed: p.executed,
    pass_rate: p.passRate,
    total_duration_ms: p.totalDuration,
    avg_duration_ms: p.avgDuration,
    median_duration_ms: p.medianDuration,
    p95_duration_ms: p.p95Duration,
    min_duration_ms: p.minDuration,
    max_duration_ms: p.maxDuration,
    unique_files: p.uniqueFiles,
  }));
}

/**
 * Builds per-spec-file breakdown rows for the current run using the same
 * aggregation logic as the HTML report (`computeFileStats`), with pass rate
 * computed as (passed + flaky) / total to match the HTML Files section.
 *
 * @param {object} reportData - The JSON report data object.
 * @returns {Record<string, unknown>[]} One row per spec file, sorted by total test count.
 */
export function buildFileBreakdownRows(reportData) {
  const suites = reportData?.testRun?.suites || [];
  const allCases = collectAllCases(suites);

  return computeFileStats(allCases).map((f) => ({
    file: f.fileName,
    total: f.total,
    passed: f.passed,
    flaky: f.flakyCount,
    failed: f.failed,
    timed_out: f.timedOut,
    interrupted: f.interrupted,
    skipped: f.skipped,
    pass_rate: calculatePassRate(f.passed + f.flakyCount, f.total) ?? 0,
    total_duration_ms: f.totalDuration,
    avg_duration_ms: f.avgDuration,
  }));
}

/**
 * Builds tabular failed test rows (failed, timedOut, and interrupted) for interactive
 * paginated summary output.
 *
 * @param {object} reportData - The JSON report data object.
 * @returns {Record<string, unknown>[]} One row per failed test case.
 */
export function buildFailedTestRows(reportData) {
  const failedCases = collectFailedCases(reportData?.testRun?.suites);
  return failedCases.map((tc) => ({
    project: tc.project && tc.project !== 'unknown' ? tc.project : '',
    file: tc.fileName || '',
    title: tc.title || '',
    status: tc.status || '',
    duration_ms: typeof tc.duration === 'number' ? tc.duration : 0,
  }));
}

/**
 * Parses flags accepted by `zr summary` after the command name.
 *
 * @param {string[]} args - Arguments following `summary`.
 * @returns {object} Parsed flag values.
 * @returns {boolean} returns.projects - Whether `--projects` was requested.
 * @returns {boolean} returns.files - Whether `--files` was requested.
 * @returns {number | undefined} returns.limit - Explicit row limit from `--limit <N>`.
 * @returns {boolean} returns.export - Whether `-e/--export` was requested.
 * @returns {string | undefined} returns.exportPath - Optional CSV target path from `-e/--export`.
 * @returns {boolean} returns.remote - Whether `--remote` was requested.
 * @returns {boolean} returns.interactive - Whether `--interactive` pagination mode was requested.
 */
function parseSummaryFlags(args) {
  const projects = args.includes('--projects');
  const files = args.includes('--files');
  const remote = args.includes('--remote');
  const interactive = args.includes('--interactive');

  if (projects && files) {
    throw new Error('"--projects" and "--files" are mutually exclusive.');
  }

  const limitIdx = args.indexOf('--limit');
  const limit = limitIdx >= 0 ? parseNonNegativeInt(args[limitIdx + 1], '--limit') : undefined;

  let exportPath;
  const exportIdx = args.findIndex((a) => a === '--export' || a === '-e');
  if (exportIdx >= 0) {
    const next = args[exportIdx + 1];
    if (next && !next.startsWith('-')) {
      exportPath = next;
    }
  }

  return { projects, files, limit, export: exportIdx >= 0, exportPath, remote, interactive };
}

/**
 * Fetches the most recent run's report data from the configured remote history server.
 *
 * Credentials resolve from CLI flags (`--server-url`, `--api-key`, `--project-id`),
 * environment variables (`ZEN_SERVER_URL`, `ZEN_SERVER_API_KEY`, `ZEN_PROJECT_ID`),
 * or the Zen config file — matching `zr show --remote` and `zr history --remote`.
 *
 * @param {string} cwd - Current working directory.
 * @param {string} outputDir - Report output directory name used to resolve remote history config.
 * @param {string[]} [args=[]] - CLI arguments passed to `summary` (scanned for credential flags).
 * @returns {Promise<object>} The reconstructed ReportData for the latest remote run.
 */
async function fetchLatestRemoteReportData(cwd, outputDir, args = []) {
  const { remoteConfig, missing } = resolveRemoteBrowseOnce(args, cwd, outputDir);
  if (!remoteConfig) {
    const detail =
      missing.length > 0
        ? capitalizeFirst(missingCredentialsClause(missing))
        : 'Remote history is not configured for this project';
    throw new Error(
      `${detail}. Set "history.serverUrl" and "history.apiKey" in your Zen config, or the ZEN_SERVER_URL and ZEN_SERVER_API_KEY environment variables, or pass --server-url and --api-key to use "zr summary --remote".`
    );
  }

  const { RemoteHistoryStore } = await import('../../dist/index.js');
  const remoteStore = new RemoteHistoryStore({ ...remoteConfig, outputDir });
  try {
    const history = await remoteStore.getHistoryData({ windowSize: 1, sections: ['runs'] });
    const runs = history.runs || [];
    if (runs.length === 0) {
      throw new Error('No remote runs found for the configured project and API key.');
    }
    const latest = runs.reduce((a, b) => (String(b.started_at) > String(a.started_at) ? b : a));
    const reportData = await remoteStore.getRunReport(latest.run_id);
    if (!reportData) {
      throw new Error(`Remote run "${latest.run_id}" could not be reconstructed from the server.`);
    }
    return reportData;
  } finally {
    await remoteStore.close();
  }
}

/**
 * Handles the `zr summary` command by reading `report.json` — or the latest run from
 * the configured remote server when `--remote` is passed — and printing a Markdown
 * summary (default), a per-project/per-spec-file breakdown table when `--projects` or
 * `--files` is passed, or a plain terminal overview with interactive paginated tables
 * when `--interactive` is passed.
 *
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @param {string[]} [args=[]] - Arguments following `summary`.
 * @returns {Promise<void>}
 */
export async function handleSummary(cwd = process.cwd(), args = []) {
  const outputDir = getReportOutputDir();
  const reportJsonPath = resolve(cwd, outputDir, 'report.json');
  const flags = parseSummaryFlags(args);

  let reportData;
  if (flags.remote) {
    reportData = await fetchLatestRemoteReportData(cwd, outputDir, args);
  } else if (existsSync(reportJsonPath)) {
    try {
      const rawData = readFileSync(reportJsonPath, 'utf8');
      reportData = JSON.parse(rawData);
    } catch (err) {
      throw new Error(`Failed to read report summary: ${err.message || err}`, { cause: err });
    }
  } else {
    const remoteConfigured = Boolean(resolveRemoteHistoryConfig(cwd, outputDir));
    const remoteHint = remoteConfigured
      ? '\n  Remote history is configured — run "zr summary --remote" to summarize the latest remote run.'
      : '';
    throw new Error(
      `Report file not found at "${outputDir}/report.json".\n  Make sure you have run your tests first.${remoteHint}`
    );
  }

  if (flags.projects || flags.files) {
    const rows = flags.projects
      ? buildProjectBreakdownRows(reportData)
      : buildFileBreakdownRows(reportData);
    const columns = flags.projects ? PROJECT_BREAKDOWN_COLUMNS : FILE_BREAKDOWN_COLUMNS;
    const entityName = flags.projects ? 'projects' : 'spec files';

    if (flags.interactive && flags.export) {
      console.warn('⚠ "--interactive" is ignored when "--export" is specified.');
    }

    if (flags.interactive && !flags.export) {
      console.log();
      await printPaginatedTable(
        { columns, rows },
        `No ${entityName} found in current run.`,
        entityName,
        {
          limit: flags.limit,
          interactive: true,
          fromMenu: true,
          cwd,
          outputDir,
          footerHint: '',
        }
      );
      return;
    }

    const limitedRows = flags.limit !== undefined ? rows.slice(0, flags.limit) : rows;

    printTable(
      { columns, rows: limitedRows },
      `No ${entityName} found in current run.`,
      entityName,
      { totalCount: rows.length, footerHint: '' }
    );

    if (flags.export) {
      const defaultFilename = generateExportFilename(
        flags.projects ? 'project-breakdown' : 'file-breakdown'
      );
      exportTableToCsv(
        { columns, rows: limitedRows },
        defaultFilename,
        flags.exportPath,
        outputDir,
        cwd
      );
    }

    return;
  }

  if (flags.interactive) {
    if (flags.export) {
      console.warn(
        '⚠ "--export" is ignored on run summary without "--projects" or "--files" (use "Export to CSV" in the failed tests menu to export failures).'
      );
    }
    printTerminalRunSummary(reportData);
    const failedRows = buildFailedTestRows(reportData);
    if (failedRows.length > 0) {
      console.log(`❌ Failed Tests (${failedRows.length})\n`);
      await printPaginatedTable(
        { columns: FAILED_TESTS_COLUMNS, rows: failedRows },
        'No failed tests in current run.',
        'failed tests',
        {
          pageSize: 15,
          limit: flags.limit,
          interactive: true,
          fromMenu: true,
          cwd,
          outputDir,
          footerHint: '',
        }
      );
    }
    return;
  }

  console.log(generateMarkdownSummaryFromReport(reportData));
}
