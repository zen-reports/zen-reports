import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import {
  calculatePassRate,
  collectAllCases,
  computeFileStats,
  computePassRate,
  computeProjectStats,
  formatDuration,
  generateExportFilename,
} from '@zen-reports/zen-core';
import {
  exportTableToCsv,
  getReportOutputDir,
  getVitestVersion,
  padCenter,
  printTable,
} from './common.js';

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
 * Generates a GitHub-flavored Markdown summary string from processed report data, including run environment metadata and failed tests.
 *
 * @param {object} reportData - The JSON report data object.
 * @param {string} [cwd=process.cwd()] - Current working directory, used to detect the installed test runner version when the report carries none.
 * @returns {string} Formatted Markdown summary text.
 */
export function generateMarkdownSummaryFromReport(reportData, cwd = process.cwd()) {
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

  let md = `\n### 📊 Test Run Summary: ${titleProject} — ${titleRun}\n\n`;

  const envParts = [];
  if (summary.osName) {
    envParts.push(`**OS:** \`${summary.osName}\``);
  }
  if (summary.playwrightVersion) {
    envParts.push(`**Playwright:** \`v${summary.playwrightVersion}\``);
  } else {
    const vitestVersion = getVitestVersion(cwd);
    if (vitestVersion) {
      envParts.push(`**Vitest:** \`v${vitestVersion}\``);
    }
  }
  if (typeof summary.workers === 'number' && summary.workers > 0) {
    envParts.push(`**Workers:** \`${summary.workers}\``);
  }
  if (typeof summary.numberOfProjects === 'number' && summary.numberOfProjects > 0) {
    envParts.push(`**Projects:** \`${summary.numberOfProjects}\``);
  }
  if (Array.isArray(testRun.suites) && testRun.suites.length > 0) {
    envParts.push(`**Files:** \`${testRun.suites.length}\``);
  }
  if (summary.gitBranch || summary.gitCommit) {
    if (summary.gitBranch && summary.gitCommit) {
      envParts.push(`**Branch:** \`${summary.gitBranch}\` (\`${summary.gitCommit}\`)`);
    } else if (summary.gitBranch) {
      envParts.push(`**Branch:** \`${summary.gitBranch}\``);
    } else {
      envParts.push(`**Commit:** \`${summary.gitCommit}\``);
    }
  }

  if (testRun.executorName || testRun.executorEmail) {
    envParts.push(`**Executed by:** \`${testRun.executorName || testRun.executorEmail}\``);
  }

  if (envParts.length > 0) {
    md += `> ${envParts.join(' | ')}\n\n`;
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

  const widths = headers.map((h, i) => Math.max(h.length, values[i].length, 3));
  const headerRow = `| ${headers.map((h, i) => padCenter(h, widths[i])).join(' | ')} |`;
  const sepRow = `| ${widths.map((w) => ':' + '-'.repeat(w - 2) + ':').join(' | ')} |`;
  const valueRow = `| ${values.map((v, i) => padCenter(v, widths[i])).join(' | ')} |`;

  md += `${headerRow}\n${sepRow}\n${valueRow}\n`;

  const failedCases = collectFailedCases(testRun.suites);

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

  return md;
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
 * Parses flags accepted by `zr summary` after the command name.
 *
 * @param {string[]} args - Arguments following `summary`.
 * @returns {object} Parsed flag values.
 * @returns {boolean} returns.projects - Whether `--projects` was requested.
 * @returns {boolean} returns.files - Whether `--files` was requested.
 * @returns {number | undefined} returns.limit - Explicit row limit from `--limit <N>`.
 * @returns {boolean} returns.export - Whether `-e/--export` was requested.
 * @returns {string | undefined} returns.exportPath - Optional CSV target path from `-e/--export`.
 */
function parseSummaryFlags(args) {
  const projects = args.includes('--projects');
  const files = args.includes('--files');

  if (projects && files) {
    throw new Error('"--projects" and "--files" are mutually exclusive.');
  }

  const limitIdx = args.indexOf('--limit');
  const limit = limitIdx >= 0 ? Number.parseInt(args[limitIdx + 1], 10) : undefined;

  if (limitIdx >= 0 && (Number.isNaN(limit) || limit < 0)) {
    throw new Error(
      `Invalid --limit value: "${args[limitIdx + 1] || ''}". Expected a non-negative integer.`
    );
  }

  let exportPath;
  const exportIdx = args.findIndex((a) => a === '--export' || a === '-e');
  if (exportIdx >= 0) {
    const next = args[exportIdx + 1];
    if (next && !next.startsWith('-')) {
      exportPath = next;
    }
  }

  return { projects, files, limit, export: exportIdx >= 0, exportPath };
}

/**
 * Handles the `zr summary` command by reading `report.json` and printing a
 * Markdown summary, or a per-project/per-spec-file breakdown table when
 * `--projects` or `--files` is passed.
 *
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @param {string[]} [args=[]] - Arguments following `summary`.
 * @returns {void}
 */
export function handleSummary(cwd = process.cwd(), args = []) {
  const outputDir = getReportOutputDir();
  const reportJsonPath = resolve(cwd, outputDir, 'report.json');

  if (!existsSync(reportJsonPath)) {
    throw new Error(
      `Report file not found at "${outputDir}/report.json".\n  Make sure you have run your tests first.`
    );
  }

  let reportData;
  try {
    const rawData = readFileSync(reportJsonPath, 'utf8');
    reportData = JSON.parse(rawData);
  } catch (err) {
    throw new Error(`Failed to read report summary: ${err.message || err}`, { cause: err });
  }

  const flags = parseSummaryFlags(args);

  if (flags.projects || flags.files) {
    const rows = flags.projects
      ? buildProjectBreakdownRows(reportData)
      : buildFileBreakdownRows(reportData);
    const columns = flags.projects ? PROJECT_BREAKDOWN_COLUMNS : FILE_BREAKDOWN_COLUMNS;
    const entityName = flags.projects ? 'projects' : 'spec files';
    const limitedRows = flags.limit !== undefined ? rows.slice(0, flags.limit) : rows;

    printTable(
      { columns, rows: limitedRows },
      `No ${entityName} found in current run.`,
      entityName,
      { totalCount: rows.length }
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

  console.log(generateMarkdownSummaryFromReport(reportData));
}
