import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { computePassRate, formatDuration } from '@zen-reports/zen-core';
import { getReportOutputDir, getVitestVersion, padCenter } from './common.js';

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
 * Handles the `zr summary` command by reading `report.json` and printing a Markdown summary.
 *
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @returns {void}
 */
export function handleSummary(cwd = process.cwd()) {
  const outputDir = getReportOutputDir();
  const reportJsonPath = resolve(cwd, outputDir, 'report.json');

  if (!existsSync(reportJsonPath)) {
    throw new Error(
      `Report file not found at "${outputDir}/report.json".\n  Make sure you have run your tests first.`
    );
  }

  try {
    const rawData = readFileSync(reportJsonPath, 'utf8');
    const reportData = JSON.parse(rawData);
    const summaryMd = generateMarkdownSummaryFromReport(reportData);

    console.log(summaryMd);
  } catch (err) {
    throw new Error(`Failed to read report summary: ${err.message || err}`, { cause: err });
  }
}
