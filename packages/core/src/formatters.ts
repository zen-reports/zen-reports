import { computePassRate } from './statsUtils.js';
import { DEFAULT_TEST_ENVIRONMENT } from './types/report.js';
import type { ResultSummary } from './types/report.js';

/**
 * Calculates integer pass rate percentage safely without false 100% when failures exist or false 0% when passes exist.
 *
 * @param passed - Number of passed tests.
 * @param total - Total number of tests.
 * @returns Pass rate percentage (0-100) or null if total is 0.
 */
export function calculatePassRate(passed: number, total: number): number | null {
  if (!total || total <= 0) return null;
  const rawPct = (passed / total) * 100;

  // Prevent rounding up to 100% when there are failures/non-passed outcomes
  if (passed < total && rawPct >= 99.5) {
    return Math.floor(rawPct);
  }

  // Prevent rounding down to 0% when there are passing tests
  if (passed > 0 && rawPct <= 0.5) {
    return Math.ceil(rawPct);
  }

  return Math.round(rawPct);
}

const DATE_FMT: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
};

/**
 * Escapes special HTML characters to prevent XSS injection.
 *
 * @param html - Raw string containing HTML characters.
 * @returns Sanitized HTML string.
 */
export function escapeHTML(html: string): string {
  return html
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Formats a duration in milliseconds into a concise time string (e.g., "450ms", "45s", "3m 15s").
 *
 * @param ms - Duration in milliseconds.
 * @returns Formatted duration string.
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;

  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;

  if (minutes > 0) return `${minutes}m ${secs}s`;

  return `${secs}s`;
}

/**
 * Formats a duration in milliseconds into a decimal seconds string for tooltips and badges (e.g., "2.4s", "450ms").
 *
 * @param ms - Duration in milliseconds, or null/undefined.
 * @returns Formatted verbose duration string.
 */
export function formatDurationVerbose(ms?: number | null): string {
  if (ms === null || ms === undefined || isNaN(ms)) return '0ms';

  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;

  return `${ms}ms`;
}

/**
 * Shared implementation for `formatDate` and `formatDateLocal`: renders a
 * "date · time" string in the viewer's local timezone, optionally with a short
 * timezone name appended to the time.
 *
 * @param iso - ISO 8601 timestamp string.
 * @param withTimeZoneName - Whether to append a short timezone name (e.g. "IST") to the time.
 * @returns Formatted date and time string.
 */
function formatDateTime(iso: string, withTimeZoneName: boolean): string {
  const d = new Date(iso);

  return (
    d.toLocaleDateString('en-US', DATE_FMT) +
    ' · ' +
    d.toLocaleTimeString(
      'en-US',
      withTimeZoneName
        ? { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }
        : { hour: '2-digit', minute: '2-digit' }
    )
  );
}

/**
 * Formats an ISO 8601 timestamp string into a human-readable date and time (e.g. "Sep 20, 2026 · 05:38 AM IST").
 *
 * @param iso - ISO timestamp string.
 * @returns Formatted date and time string.
 */
export function formatDate(iso: string): string {
  return formatDateTime(iso, true);
}

/**
 * Formats an ISO 8601 timestamp string into a human-readable date and time in the
 * viewer's local timezone, without a timezone name (e.g. "Sep 20, 2026 · 05:38 AM").
 *
 * Use when every row is already rendered in the viewer's timezone and the
 * timezone label would be redundant noise.
 *
 * @param iso - ISO 8601 timestamp string.
 * @returns Formatted date and time string without a timezone name.
 */
export function formatDateLocal(iso: string): string {
  return formatDateTime(iso, false);
}

/**
 * Formats a start and end ISO timestamp into a smart, non-repetitive date-time range string.
 * e.g., "Sep 20, 2026 • 05:38:12 AM – 05:40:26 AM IST" (for same-day runs)
 *
 * @param startIso - Start ISO timestamp.
 * @param endIso - Optional end ISO timestamp.
 * @returns Formatted date range string.
 */
export function formatDateRange(startIso: string, endIso?: string): string {
  if (!startIso) return '';

  const start = new Date(startIso);
  if (isNaN(start.getTime())) return startIso;

  if (!endIso) {
    return formatDate(startIso);
  }

  const end = new Date(endIso);
  if (isNaN(end.getTime())) {
    return formatDate(startIso);
  }

  const startDateStr = start.toLocaleDateString('en-US', DATE_FMT);
  const endDateStr = end.toLocaleDateString('en-US', DATE_FMT);

  const startTimeStr = start.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const endTimeStr = end.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  });

  if (startDateStr === endDateStr) {
    return `${startDateStr}  •  ${startTimeStr} – ${endTimeStr}`;
  }

  const startTimeShort = start.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return `${startDateStr}, ${startTimeShort} – ${endDateStr}, ${endTimeStr}`;
}

/**
 * Splits an ISO timestamp into a human-readable date line ("Sep 18, 2026")
 * and an AM/PM time line ("04:57 AM") for two-line chart labels.
 *
 * @param iso - ISO timestamp string.
 * @returns Tuple of [dateString, timeString].
 */
export function formatDateParts(iso: string): [string, string] {
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-US', DATE_FMT);
  const time = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return [date, time];
}

/**
 * Truncates a file name in the middle while preserving its file extension.
 *
 * @param fileName - Spec file name or path.
 * @param maxLength - Maximum allowed string length (default: 40).
 * @returns Truncated file string with ellipsis.
 */
export function truncateFileName(fileName: string, maxLength: number = 40): string {
  if (fileName.length <= maxLength) return fileName;

  const extensionIndex = fileName.lastIndexOf('.');
  const extension = extensionIndex !== -1 ? fileName.slice(extensionIndex) : '';
  const nameWithoutExt = extensionIndex !== -1 ? fileName.slice(0, extensionIndex) : fileName;
  const availableNameLength = maxLength - extension.length - 3;

  if (availableNameLength <= 1) {
    const stemStart = nameWithoutExt.slice(0, Math.max(1, availableNameLength + 3));
    return `${stemStart}...${extension}`;
  }

  const halfLen = Math.floor(availableNameLength / 2);
  const start = nameWithoutExt.slice(0, halfLen + (availableNameLength % 2));
  const end = nameWithoutExt.slice(-halfLen);

  return `${start}...${end}${extension}`;
}

/**
 * Truncates long file directory paths in the middle (e.g., "src/.../spec.ts").
 *
 * @param filePath - Full relative file path string.
 * @returns Path string with middle directory components collapsed into "...".
 */
export function truncateMiddlePath(filePath: string): string {
  if (!filePath) return '';

  const sep = filePath.includes('\\') ? '\\' : '/';
  const normalized = filePath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  if (parts.length <= 2) return filePath;

  const fileName = parts[parts.length - 1];
  const rootDir = parts[0] ? parts[0] : parts[1] ? `${sep}${parts[1]}` : '';

  if (parts.length > 3) {
    return `${rootDir}${sep}...${sep}${fileName}`;
  }

  if (parts[0] === '') {
    return filePath;
  }

  return `${parts[0]}${sep}...${sep}${fileName}`;
}

/**
 * Formats an execution environment value for display ('ci' → 'CI', 'local' → 'Local').
 *
 * @param env - Raw execution environment value from the run summary.
 * @returns Human-readable environment label, or 'Unknown' when unset or unrecognized.
 */
function formatExecutionEnvironment(env?: string): string {
  if (env === 'ci') return 'CI';
  if (env === 'local') return 'Local';
  return 'Unknown';
}

/**
 * Builds the terminal hint line shown when no test environment has been configured.
 *
 * @param testEnvironment - Resolved target environment label for the run.
 * @returns Hint string when the environment is not configured, otherwise null.
 */
export function getTestEnvironmentHint(testEnvironment?: string): string | null {
  if ((testEnvironment ?? DEFAULT_TEST_ENVIRONMENT) === DEFAULT_TEST_ENVIRONMENT) {
    return '💡 Configure the "testEnvironment" option in your reporter configuration (or set the ZEN_REPORTER_ENV environment variable) to provide a Test Environment value.';
  }
  return null;
}
/**
 * Builds the grouped terminal footer hint lines for the end-of-run output.
 *
 * The test environment hint comes first (only when the environment is not configured),
 * followed by the optional `zr show` hint, so the hints read as one block at the
 * bottom of the terminal output.
 *
 * @param testEnvironment - The resolved run environment label (`ZEN_REPORTER_ENV` → `testEnvironment` → default).
 * @param showReportHint - The `zr show` hint line to include, or `undefined` when the report opened automatically.
 * @returns The footer hint lines, possibly empty.
 */
export function buildTerminalFooterHints(
  testEnvironment: string | undefined,
  showReportHint?: string
): string[] {
  const hints: string[] = [];
  const testEnvironmentHint = getTestEnvironmentHint(testEnvironment);
  if (testEnvironmentHint) {
    hints.push(testEnvironmentHint);
  }
  if (showReportHint) {
    hints.push(showReportHint);
  }
  return hints;
}

/**
 * Generates an ASCII terminal summary block with a run metadata header and a table summarizing
 * run counts, status, duration, and pass rate.
 *
 * The header block lists the project name, test run name, `Executed by` (omitted when unknown),
 * `Execution Environment` (`CI`, `Local`, or `Unknown`), and `Test Environment` (defaulting to
 * `Not configured`), followed by a blank line, then the bordered status table.
 *
 * @param summary - ResultSummary object.
 * @param projectName - Optional project name for the header block.
 * @param testRunName - Optional test run name for the header block.
 * @param executor - Optional executor name or email for the header block.
 * @returns ASCII formatted summary block string for terminal display.
 */
export function generateTerminalSummaryTable(
  summary: ResultSummary,
  projectName?: string,
  testRunName?: string,
  executor?: string
): string {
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

  const titleLine = 'Test Summary';
  const underline = '='.repeat(titleLine.length);
  const headerLabels = [
    'Project',
    'Test Run Name',
    'Executed by',
    'Execution Environment',
    'Test Environment',
  ];
  const labelWidth = Math.max(...headerLabels.map((label) => label.length + 1));
  const headerLines: string[] = [titleLine, underline];

  /**
   * Appends a 'Label: value' header line when the value is non-empty.
   *
   * @param label - Field label without its colon.
   * @param value - Field value to display; omitted from the header when empty.
   * @returns {void}
   */
  function addField(label: string, value: string | undefined): void {
    if (value === undefined || value.trim().length === 0) return;
    const sanitized = value.replace(/\r?\n/g, ' ');
    headerLines.push(`${(label + ':').padEnd(labelWidth)} ${sanitized}`);
  }

  addField('Project', projectName || 'Test Automation Project');
  addField('Test Run Name', testRunName || 'Test Run');
  addField('Executed by', executor);
  addField('Execution Environment', formatExecutionEnvironment(summary.executionEnvironment));
  addField('Test Environment', summary.testEnvironment || DEFAULT_TEST_ENVIRONMENT);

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

  const widths = headers.map((h, i) => Math.max(h.length, values[i].length));

  const border = `+${widths.map((w) => '-'.repeat(w + 2)).join('+')}+`;
  const formatRow = (cells: string[]) =>
    `| ${cells.map((c, i) => c.padEnd(widths[i])).join(' | ')} |`;

  return `${headerLines.join('\n')}\n\n${border}\n${formatRow(headers)}\n${border}\n${formatRow(values)}\n${border}`;
}
