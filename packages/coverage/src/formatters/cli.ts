import type { CoverageReportPayload } from '@zen-reports/zen-core';
import { evaluateCoverageThresholds } from '../v8Mapper.js';

/**
 * Formats an optional percentage number for table display.
 *
 * @param pct - Percentage value or `null` when total is zero.
 * @returns Formatted percentage string such as `'85.50%'` or `'N/A'`.
 */
export function formatPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined) return 'N/A';
  return `${pct.toFixed(2)}%`;
}

/**
 * Compacts sorted uncovered 1-based line numbers into concise ranges (e.g. `'4, 7-9, 14'`).
 *
 * @param lineHits - Per-line hit map (`lineNum -> hits`).
 * @param maxChars - Maximum output string length before truncating with `...`.
 * @returns Compacted uncovered line ranges string.
 */
export function formatUncoveredLines(
  lineHits?: Readonly<Record<string, number>>,
  maxChars = 28
): string {
  if (!lineHits) return '';
  const uncovered = Object.entries(lineHits)
    .filter(([, hits]) => hits <= 0)
    .map(([line]) => Number(line))
    .filter((n) => Number.isInteger(n) && n > 0)
    .sort((a, b) => a - b);

  if (uncovered.length === 0) return '';

  const ranges: string[] = [];
  let start = uncovered[0];
  let end = uncovered[0];

  for (let i = 1; i < uncovered.length; i++) {
    if (uncovered[i] === end + 1) {
      end = uncovered[i];
    } else {
      ranges.push(start === end ? String(start) : `${start}-${end}`);
      start = uncovered[i];
      end = uncovered[i];
    }
  }
  ranges.push(start === end ? String(start) : `${start}-${end}`);

  const joined = ranges.join(', ');
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, Math.max(0, maxChars - 3))}...`;
}

/**
 * Options for formatting the CLI coverage summary table.
 */
export interface FormatCliReportOptions {
  /** Report title header. */
  name?: string;
  /** Whether to colorize percentages when stdout is a TTY. Defaults to `process.stdout.isTTY`. */
  useColor?: boolean;
  /** Whether to set `process.exitCode = 1` when thresholds fail. Defaults to `true`. */
  failOnThreshold?: boolean;
}

/**
 * Applies ANSI color formatting based on percentage tier when color output is enabled.
 *
 * @param text - Formatted text to colorize.
 * @param pct - Percentage value or null.
 * @param useColor - Whether ANSI colors are enabled.
 * @returns Colorized or plain string.
 */
function colorizePct(text: string, pct: number | null | undefined, useColor: boolean): string {
  if (!useColor || pct === null || pct === undefined) return text;
  if (pct >= 80) return `\x1b[32m${text}\x1b[0m`;
  if (pct >= 50) return `\x1b[33m${text}\x1b[0m`;
  return `\x1b[31m${text}\x1b[0m`;
}

/**
 * Formats a console summary table and evaluates coverage thresholds.
 *
 * @param report - Canonical coverage report payload.
 * @param options - Formatting and threshold exit-code behavior options.
 * @returns Formatted CLI table string and evaluated threshold pass/fail flag.
 */
export function formatCliReport(
  report: CoverageReportPayload,
  options: FormatCliReportOptions = {}
): { output: string; thresholdPassed: boolean | null } {
  const useColor = options.useColor ?? Boolean(process.stdout?.isTTY);
  const failOnThreshold = options.failOnThreshold ?? true;

  const rows = report.files.map((file) => ({
    file: file.filePath,
    linesPct: formatPct(file.summary.linesPct),
    linesRawPct: file.summary.linesPct,
    linesRatio: `${file.summary.linesCovered}/${file.summary.linesTotal}`,
    stmtsPct: formatPct(file.summary.statementsPct),
    stmtsRawPct: file.summary.statementsPct,
    uncovered: formatUncoveredLines(file.lineHits),
  }));

  const allFilesRow = {
    file: 'All files',
    linesPct: formatPct(report.summary.linesPct),
    linesRawPct: report.summary.linesPct,
    linesRatio: `${report.summary.linesCovered}/${report.summary.linesTotal}`,
    stmtsPct: formatPct(report.summary.statementsPct),
    stmtsRawPct: report.summary.statementsPct,
    uncovered: '',
  };

  const fileWidth = Math.max(
    'File'.length,
    allFilesRow.file.length,
    ...rows.map((r) => r.file.length)
  );
  const linesWidth = Math.max(
    'Lines %'.length,
    allFilesRow.linesPct.length,
    ...rows.map((r) => r.linesPct.length)
  );
  const ratioWidth = Math.max(
    'Covered'.length,
    allFilesRow.linesRatio.length,
    ...rows.map((r) => r.linesRatio.length)
  );
  const stmtsWidth = Math.max(
    'Stmts %'.length,
    allFilesRow.stmtsPct.length,
    ...rows.map((r) => r.stmtsPct.length)
  );
  const uncoveredWidth = Math.max('Uncovered Lines'.length, ...rows.map((r) => r.uncovered.length));

  const sep = `${'-'.repeat(fileWidth + 2)}+${'-'.repeat(linesWidth + 2)}+${'-'.repeat(ratioWidth + 2)}+${'-'.repeat(stmtsWidth + 2)}+${'-'.repeat(uncoveredWidth + 2)}`;

  const formatRow = (row: typeof allFilesRow): string => {
    const fileCol = row.file.padEnd(fileWidth);
    const linesPadded = row.linesPct.padStart(linesWidth);
    const linesCol = colorizePct(linesPadded, row.linesRawPct, useColor);
    const ratioCol = row.linesRatio.padStart(ratioWidth);
    const stmtsPadded = row.stmtsPct.padStart(stmtsWidth);
    const stmtsCol = colorizePct(stmtsPadded, row.stmtsRawPct, useColor);
    const uncoveredCol = row.uncovered.padEnd(uncoveredWidth);
    return ` ${fileCol} | ${linesCol} | ${ratioCol} | ${stmtsCol} | ${uncoveredCol} `;
  };

  const header = ` ${'File'.padEnd(fileWidth)} | ${'Lines %'.padStart(linesWidth)} | ${'Covered'.padStart(ratioWidth)} | ${'Stmts %'.padStart(stmtsWidth)} | ${'Uncovered Lines'.padEnd(uncoveredWidth)} `;

  const lines: string[] = [];
  if (options.name) {
    lines.push(options.name);
  }
  lines.push(sep, header, sep, formatRow(allFilesRow), sep);
  for (const row of rows) {
    lines.push(formatRow(row));
  }
  lines.push(sep);

  const thresholdPassed =
    report.thresholdPassed !== undefined
      ? report.thresholdPassed
      : evaluateCoverageThresholds(report.summary, report.thresholds);

  if (report.thresholds && thresholdPassed !== null) {
    const statusText = thresholdPassed
      ? 'Coverage thresholds passed.'
      : 'Coverage thresholds FAILED.';
    lines.push(statusText);
    if (!thresholdPassed && failOnThreshold) {
      process.exitCode = 1;
    }
  }

  return {
    output: lines.join('\n'),
    thresholdPassed,
  };
}
