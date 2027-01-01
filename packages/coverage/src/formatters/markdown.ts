import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CoverageReportPayload } from '@zen-reports/zen-core';
import { formatPct, formatUncoveredLines } from './cli.js';
import { evaluateCoverageThresholds } from '../v8Mapper.js';

/**
 * Escapes pipe characters for safe inclusion in a GitHub-flavored Markdown table cell.
 *
 * @param value - Raw cell string.
 * @returns Escaped cell string.
 */
function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|');
}

/**
 * Formats a `CoverageReportPayload` as a CI-ready Markdown summary table.
 *
 * @param report - Canonical coverage report payload.
 * @param title - Optional section heading title.
 * @returns Markdown string ready for `GITHUB_STEP_SUMMARY` or PR comments.
 */
export function formatMarkdownReport(
  report: CoverageReportPayload,
  title = 'Code Coverage Summary'
): string {
  const lines: string[] = [`## ${title}`, ''];

  if (report.runner) {
    lines.push(`Runner: \`${report.runner}\` | Files: **${report.files.length}**`);
    lines.push('');
  }

  lines.push('| File | Lines % | Covered / Total | Statements % | Uncovered Lines |');
  lines.push('| --- | ---: | ---: | ---: | --- |');

  lines.push(
    `| **All files** | **${formatPct(report.summary.linesPct)}** | **${report.summary.linesCovered}/${report.summary.linesTotal}** | **${formatPct(report.summary.statementsPct)}** | — |`
  );

  for (const file of report.files) {
    const uncovered = formatUncoveredLines(file.lineHits, 40) || '—';
    lines.push(
      `| \`${escapeMdCell(file.filePath)}\` | ${formatPct(file.summary.linesPct)} | ${file.summary.linesCovered}/${file.summary.linesTotal} | ${formatPct(file.summary.statementsPct)} | ${escapeMdCell(uncovered)} |`
    );
  }

  const thresholdPassed =
    report.thresholdPassed !== undefined
      ? report.thresholdPassed
      : evaluateCoverageThresholds(report.summary, report.thresholds);

  if (report.thresholds && thresholdPassed !== null) {
    lines.push('');
    lines.push(
      thresholdPassed
        ? '✅ **Thresholds:** Passed'
        : `❌ **Thresholds:** Failed (required: ${JSON.stringify(report.thresholds)})`
    );
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Writes the Markdown coverage summary to `<outputDir>/coverage-summary.md` and
 * optionally appends it to `GITHUB_STEP_SUMMARY`.
 *
 * @param report - Canonical coverage report payload.
 * @param outputDir - Output directory path.
 * @param options - Optional title and GitHub step summary flag.
 * @returns Absolute path to the written Markdown file.
 */
export function writeMarkdownReport(
  report: CoverageReportPayload,
  outputDir: string,
  options: { title?: string; writeGithubStepSummary?: boolean } = {}
): string {
  const markdown = formatMarkdownReport(report, options.title);
  fs.mkdirSync(outputDir, { recursive: true });
  const mdPath = path.join(outputDir, 'coverage-summary.md');
  fs.writeFileSync(mdPath, markdown, 'utf8');

  if (options.writeGithubStepSummary && process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, 'utf8');
  }

  return mdPath;
}
