import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, relative, resolve } from 'path';
import * as clack from '@clack/prompts';
import pc from 'picocolors';
import {
  exportToCsvString,
  formatDuration,
  generateExportFilename,
  normalizeHistoryFilters,
} from '@zen-reports/zen-core';
import { getReportOutputDir, loadZenConfig } from '../../dist/index.js';

export {
  getOsName,
  getPlaywrightVersion,
  getReportOutputDir,
  getVitestVersion,
  getZenReporterVersion,
  loadZenConfig,
} from '../../dist/index.js';

/**
 * Returns the path to the cached resolved Zen config file (`<historyDir>/.zen-config.json`).
 *
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name.
 * @returns {string} Absolute path to `.zen-config.json`.
 */
function cachedZenConfigPath(cwd, historyDir = 'zen-report') {
  return resolve(cwd, historyDir, '.zen-config.json');
}

/**
 * Reads the resolved Zen configuration, checking `<historyDir>/.zen-config.json` first and falling back to the project Zen config file (`zen.config.ts`/`.js`).
 *
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name.
 * @returns {object | null} Parsed Zen configuration object, or null if not found or invalid.
 */
export function readResolvedZenConfig(cwd, historyDir = 'zen-report') {
  try {
    const cachedPath = cachedZenConfigPath(cwd, historyDir);
    if (existsSync(cachedPath)) {
      return JSON.parse(readFileSync(cachedPath, 'utf-8'));
    }
    return loadZenConfig(cwd, cwd);
  } catch {
    /* ignore config parse errors */
  }
  return null;
}

/**
 * Reads partial remote history fields from `<historyDir>/.zen-config.json` or the
 * project Zen config file (`zen.config.ts`/`.js`) whenever `history.mode === 'remote'`,
 * without requiring both `serverUrl` and `apiKey` to be present simultaneously.
 *
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name.
 * @returns {object | null} Partial remote history config when `history.mode === 'remote'`, else null.
 */
function readRemoteHistoryFields(cwd, historyDir = 'zen-report') {
  const hasCachedConfig = existsSync(cachedZenConfigPath(cwd, historyDir));
  const zenConfig = readResolvedZenConfig(cwd, historyDir);
  if (zenConfig?.history?.mode !== 'remote') return null;

  let apiKey = zenConfig.history.apiKey;
  if (!apiKey && hasCachedConfig) {
    // Only fall back to project zen.config when .zen-config.json was read (it may omit apiKey);
    // when no .zen-config.json exists, readResolvedZenConfig already called loadZenConfig.
    try {
      const projectConfig = loadZenConfig(cwd, cwd);
      apiKey = projectConfig?.history?.apiKey;
    } catch {
      /* ignore config parse errors */
    }
  }
  return {
    ...zenConfig.history,
    apiKey,
  };
}

/**
 * Resolves remote history configuration from `<historyDir>/.zen-config.json` or the project Zen config file (`zen.config.ts`/`.js`).
 * The server URL falls back to `ZEN_SERVER_URL` and the API key to `ZEN_SERVER_API_KEY` when unset in config.
 *
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name.
 * @returns {object | null} Remote history config if remote mode is configured with serverUrl and apiKey, else null.
 */
export function resolveRemoteHistoryConfig(cwd, historyDir = 'zen-report') {
  const fields = readRemoteHistoryFields(cwd, historyDir);
  if (!fields) return null;
  const serverUrl = fields.serverUrl || process.env.ZEN_SERVER_URL;
  const apiKey = fields.apiKey || process.env.ZEN_SERVER_API_KEY;
  if (serverUrl && apiKey) {
    return {
      ...fields,
      serverUrl,
      apiKey,
    };
  }
  return null;
}

/**
 * Extracts the value that follows a known flag from a CLI argument list.
 *
 * @param {string[]} args - Raw CLI arguments.
 * @param {string} flag - Flag name, e.g. `--project`.
 * @returns {string | undefined} Flag value, or undefined when the flag is absent.
 */
export function getFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx < 0) return undefined;
  const val = args[idx + 1];
  if (val === undefined || val.startsWith('-')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return val;
}

/**
 * Resolves remote history credentials for remote browsing commands and reports which
 * required values could not be resolved, so callers can name the missing server URL
 * and/or API key precisely instead of a generic "config or API key missing".
 *
 * CLI flags take precedence over environment variables, which take precedence over the
 * Zen config file — mirroring the resolution order of `zr history upload`.
 *
 * @param {string[]} args - Raw CLI arguments to scan for `--server-url`, `--api-key`, and `--project-id` values.
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name used to resolve the Zen config.
 * @returns {{ serverUrl: string | undefined, apiKey: string | undefined, projectId: string | undefined, missing: string[] }} Resolved credentials plus human-readable names of any required values that are missing.
 */
export function resolveRemoteBrowseCredentials(args, cwd, historyDir = 'zen-report') {
  const configRemote = readRemoteHistoryFields(cwd, historyDir) || {};
  const serverUrl =
    getFlagValue(args, '--server-url') || process.env.ZEN_SERVER_URL || configRemote.serverUrl;
  const apiKey =
    getFlagValue(args, '--api-key') || process.env.ZEN_SERVER_API_KEY || configRemote.apiKey;
  const projectId =
    getFlagValue(args, '--project-id') || process.env.ZEN_PROJECT_ID || configRemote.projectId;
  const missing = [];
  if (!serverUrl) missing.push('server URL');
  if (!apiKey) missing.push('API key');
  return { serverUrl, apiKey, projectId, missing };
}

/**
 * Resolves remote history credentials once for remote browsing commands (`zr show --remote`,
 * `zr history runs --remote`, `zr history report --remote`, `zr history projects --remote`),
 * returning both the remote config (when complete) and the list of missing credential names.
 *
 * @param {string[]} args - Raw CLI arguments to scan for `--server-url`, `--api-key`, and `--project-id` values.
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name used to resolve the Zen config.
 * @returns {{ remoteConfig: object | null, missing: string[] }} Resolved remote config when both serverUrl and apiKey resolve (else null) and the missing credential names.
 */
export function resolveRemoteBrowseOnce(args, cwd, historyDir = 'zen-report') {
  const { serverUrl, apiKey, projectId, missing } = resolveRemoteBrowseCredentials(
    args,
    cwd,
    historyDir
  );
  return {
    remoteConfig: missing.length === 0 ? { mode: 'remote', serverUrl, apiKey, projectId } : null,
    missing,
  };
}

/**
 * Capitalizes the first character of a string.
 *
 * @param {string} text - Text to capitalize.
 * @returns {string} Text with its first character uppercased.
 */
export function capitalizeFirst(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Builds a clause naming which remote credential values could not be resolved,
 * so `--remote` messages point at the exact value to supply instead of a generic
 * "configuration or API key is missing".
 *
 * @param {string[]} missing - Human-readable names of the missing values (e.g. `['server URL', 'API key']`).
 * @returns {string} Clause like "the remote server URL and API key are missing".
 */
export function missingCredentialsClause(missing) {
  if (missing.length === 0) return 'the remote credentials could not be resolved';
  const missingList = missing.join(' and ');
  const isMissing = missing.length === 1 ? 'is' : 'are';
  return `the remote ${missingList} ${isMissing} missing`;
}

/**
 * Pings the remote server's /health endpoint with a timeout and reports the HTTP
 * status and round-trip latency, so slow-but-working servers stay distinguishable
 * from unreachable ones. Shared by the interactive menu and `zr history health`.
 *
 * @param {string} rawServerUrl - Base URL of the remote Zen server (trailing slashes are tolerated).
 * @param {number} timeoutMs - Abort timeout in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number | null, elapsedMs: number | null, timedOut: boolean, error: string | null }>} Ping result; ok is true for 2xx/3xx responses.
 */
export async function pingRemoteHealth(rawServerUrl, timeoutMs) {
  const serverUrl = rawServerUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  try {
    const res = await fetch(`${serverUrl}/health`, { signal: controller.signal });
    const elapsedMs = Date.now() - startedAt;
    return { ok: res.ok, status: res.status, elapsedMs, timedOut: false, error: null };
  } catch (err) {
    return {
      ok: false,
      status: null,
      elapsedMs: null,
      timedOut: err?.name === 'AbortError',
      error: err?.message || String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks SQLite history database file size and outputs proactive maintenance tips if size exceeds thresholds.
 *
 * @param {string} historyDir - Output directory name.
 * @param {string} [cwd=process.cwd()] - Current working directory.
 */
export function checkDatabaseSizeWarning(historyDir, cwd = process.cwd()) {
  const dbPath = resolve(cwd, historyDir, 'history.db');
  if (!existsSync(dbPath)) return;

  try {
    const stats = statSync(dbPath);
    const sizeBytes = stats.size;
    const mb = (sizeBytes / (1024 * 1024)).toFixed(1);

    // Warning threshold: >= 250 MB
    if (sizeBytes >= 250 * 1024 * 1024) {
      console.warn(
        `\n\x1b[33m⚠️  Notice: SQLite history database (${historyDir}/history.db) has reached ${mb} MB.\x1b[0m`
      );
      console.warn(
        `\x1b[33m   Consider cleaning old runs to maintain snappy load times and recover disk space:\x1b[0m`
      );
      console.warn(`   \x1b[36m${'npx'} zr history clean --keep 50\x1b[0m\n`);
    }
  } catch {
    /* ignore stat errors */
  }
}

/**
 * Converts a snake_case or underscore-separated string into Proper Case / Title Case.
 *
 * @param {string} str - Input string.
 * @returns {string} Proper case string.
 */
function toProperCase(str) {
  if (str === 'count_star()' || str === 'count(*)') {
    return 'Count';
  }
  return str
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Checks whether a given value is numeric or represents a formatted number/percentage string.
 *
 * @param {unknown} val - Value to check.
 * @returns {boolean} True if the value is numeric or formatted numeric.
 */
function isNumericValue(val) {
  if (val === null || val === undefined) return false;

  if (typeof val === 'number') return true;

  if (typeof val === 'string' && val.trim() !== '') {
    if (!isNaN(Number(val))) return true;

    if (/^\d+s$/.test(val) || /^\d+m \d+s$/.test(val) || /^\d+(\.\d+)?%$/.test(val)) return true;
  }

  return false;
}

/**
 * Formats a Date instance or ISO date string into human-readable date and time format matching Zen UI standards.
 *
 * @param {Date|string|null|undefined} val - Date instance or ISO date string.
 * @returns {string} Formatted date string.
 */
export function formatDate(val) {
  if (val === null || val === undefined || val === '') return '';

  const d = val instanceof Date ? val : new Date(val);

  if (isNaN(d.getTime())) return String(val);

  const dateStr = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const timeStr = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return `${dateStr} · ${timeStr}`;
}

/**
 * Formats a Date instance or ISO date string into a sortable ISO string (YYYY-MM-DD HH:mm:ss) for CSV export.
 *
 * @param {Date|string|null|undefined} val - Date instance or ISO date string.
 * @returns {string} Formatted ISO date string.
 */
export function formatIsoDate(val) {
  if (val === null || val === undefined || val === '') return '';

  const d = val instanceof Date ? val : new Date(val);

  if (isNaN(d.getTime())) return String(val);

  const pad = (n) => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const mins = pad(d.getMinutes());
  const secs = pad(d.getSeconds());

  return `${year}-${month}-${day} ${hours}:${mins}:${secs}`;
}

/**
 * Centers a string within a specified total character width.
 *
 * @param {string} str - String to pad.
 * @param {number} width - Total target column width.
 * @returns {string} Centered string.
 */
export function padCenter(str, width) {
  const totalPad = width - str.length;

  if (totalPad <= 0) return str;

  const padLeft = Math.floor(totalPad / 2);
  const padRight = totalPad - padLeft;

  return ' '.repeat(padLeft) + str + ' '.repeat(padRight);
}

/**
 * Prints a formatted ASCII table to stdout for CLI output.
 *
 * @param {object} table - Object containing columns array and rows array.
 * @param {string[]} table.columns - Column field names.
 * @param {Record<string, unknown>[]} table.rows - Table row data.
 * @param {string} [emptyMessage='No records found.'] - Fallback message when rows are empty.
 * @param {string} [entityName='records'] - Plural entity name for count summary.
 * @param {object} [options] - Additional table formatting options.
 * @param {number} [options.offset=0] - 0-based offset for Sr. No. numbering.
 * @param {number} [options.totalCount] - Total count of records across all pages, if paginated.
 * @returns {void}
 */
export function printTable(
  { columns, rows },
  emptyMessage = 'No records found.',
  entityName = 'records',
  options = {}
) {
  if (!columns || columns.length === 0) return;

  const { offset = 0, totalCount } = options;

  const displayHeaders = [
    'Sr. No.',
    ...columns.map((c) => {
      let header = c;

      if (header === 'last_seen_at') {
        return 'Last Run At';
      }

      if (header.endsWith('_ms')) {
        header = header.slice(0, -3);
      } else {
        header = header.replace('_ms_', '_');
      }

      return toProperCase(header);
    }),
  ];

  const formattedRows = rows.map((r, idx) => [
    offset + idx + 1,
    ...columns.map((c) => {
      const val = r && c in r ? r[c] : null;

      if (val === null || val === undefined) return '';

      if (c.includes('ms')) {
        return formatDuration(val);
      }

      if (c.endsWith('_at') || val instanceof Date) {
        return formatDate(val);
      }

      return val;
    }),
  ]);

  let stringRows = formattedRows.map((row) =>
    row.map((cell) => {
      if (cell instanceof Date) return formatDate(cell);

      return String(cell);
    })
  );

  const isNumericColumn = [
    true,
    ...columns.map((_, colIdx) => {
      return formattedRows.some((row) => isNumericValue(row[colIdx + 1]));
    }),
  ];

  const termWidth =
    process.stdout.columns && process.stdout.columns > 20 ? process.stdout.columns : 0;

  const wrapCell2Lines = (cellStr, width, colName = '') => {
    const s = String(cellStr).trim();

    if (colName.endsWith('_at') && s.includes(' · ')) {
      const [datePart, timePart] = s.split(' · ');
      return [datePart, timePart];
    }

    if (s.length <= width) {
      return [s, ''];
    }

    let splitIdx = s.lastIndexOf(' ', width);

    if (splitIdx <= Math.floor(width / 3)) {
      splitIdx = width;
    }

    const line1 = s.slice(0, splitIdx).trimEnd();
    const remainder = s.slice(splitIdx).trimStart();

    if (remainder.length <= width) {
      return [line1, remainder];
    }

    const line2 = width > 3 ? `${remainder.slice(0, width - 3)}...` : remainder.slice(0, width);

    return [line1, line2];
  };

  const header2Lines = displayHeaders.map((h, colIdx) => {
    const s = h.trim();
    const maxValLen = Math.max(
      colIdx === 0 ? String(stringRows.length).length : 0,
      ...stringRows.map((r) => r[colIdx].length)
    );

    if (s.includes(' ') && s.length > Math.max(maxValLen, 6)) {
      const mid = Math.floor(s.length / 2);
      let spaceIdx = s.lastIndexOf(' ', mid);

      if (spaceIdx === -1) spaceIdx = s.indexOf(' ', mid);

      if (spaceIdx !== -1) {
        const line1 = s.slice(0, spaceIdx).trim();
        const line2 = s.slice(spaceIdx + 1).trim();
        return [line1, line2];
      }
    }

    return [s, ''];
  });

  const naturalWidths = displayHeaders.map((_, colIdx) => {
    const [h1, h2] = header2Lines[colIdx];
    const origCol = colIdx > 0 ? columns[colIdx - 1] : '';
    const maxValLen = Math.max(
      colIdx === 0 ? String(stringRows.length).length : 0,
      ...stringRows.map((row) => {
        const val = row[colIdx];
        if (origCol.endsWith('_at') && val.includes(' · ')) {
          const [dPart, tPart] = val.split(' · ');
          return Math.max(dPart.length, tPart.length);
        }
        return val.length;
      })
    );

    return Math.max(h1.length, h2.length, maxValLen);
  });

  let widths = [...naturalWidths];
  const totalCols = displayHeaders.length;

  if (termWidth > 0) {
    const overhead = totalCols * 3 + 1;
    const availableWidth = termWidth - overhead;
    let totalNaturalWidth = naturalWidths.reduce((a, b) => a + b, 0);

    if (totalNaturalWidth > availableWidth && availableWidth > totalCols * 5) {
      const flexIndices = [];
      let fixedWidthSum = 0;

      displayHeaders.forEach((_, idx) => {
        const origCol = idx > 0 ? columns[idx - 1] : '';
        const isFlex =
          idx > 0 && !isNumericColumn[idx] && !origCol.endsWith('_at') && naturalWidths[idx] > 15;

        if (isFlex) {
          flexIndices.push(idx);
        } else {
          fixedWidthSum += naturalWidths[idx];
        }
      });

      if (flexIndices.length > 0) {
        const flexAvailable = Math.max(flexIndices.length * 8, availableWidth - fixedWidthSum);
        const flexNaturalSum = flexIndices.reduce((sum, i) => sum + naturalWidths[i], 0);

        flexIndices.forEach((idx) => {
          const share = Math.floor((naturalWidths[idx] / flexNaturalSum) * flexAvailable);
          widths[idx] = Math.max(8, share);
        });
      }
    }
  }

  const wrappedHeaders = displayHeaders.map((h, i) => {
    const [h1, h2] = header2Lines[i];
    const targetW = widths[i];

    if (h1.length > targetW || h2.length > targetW) {
      return wrapCell2Lines(h, targetW);
    }

    return [h1, h2];
  });

  const hasHeaderLine2 = wrappedHeaders.some((lines) => lines[1].length > 0);

  const formatHeaderRow = (cells) => {
    const formattedCells = cells.map((cell, i) => {
      const s = String(cell);
      const w = widths[i];
      const padded = isNumericColumn[i] ? s.padStart(w) : s.padEnd(w);
      return pc.cyan(pc.bold(padded));
    });

    const vBar = pc.dim('│');
    return `${vBar} ${formattedCells.join(` ${vBar} `)} ${vBar}`;
  };

  const colorizeCell = (text, colIdx) => {
    if (!text) return text;
    if (colIdx === 0) {
      return pc.dim(text);
    }
    const colName = colIdx > 0 ? (columns[colIdx - 1] || '').toLowerCase() : '';

    if (colName === 'delta') {
      const trimmed = text.trim();
      if (trimmed.startsWith('+')) {
        // In duration context (+ is slower / red), in pass rate (+ is higher / green)
        return columns.includes('pass_rate') ? pc.green(text) : pc.red(text);
      }
      if (trimmed.startsWith('-') && trimmed.length > 1) {
        // In duration context (- is faster / green), in pass rate (- is lower / red)
        return columns.includes('pass_rate') ? pc.red(text) : pc.green(text);
      }
      return pc.dim(text);
    }

    if (colName === 'status') {
      const lower = text.toLowerCase();
      if (lower === 'passed') return pc.green(text);
      if (lower === 'failed') return pc.red(text);
      if (lower === 'flaky' || lower === 'timed out' || lower === 'timed_out')
        return pc.yellow(text);
      if (lower === 'skipped') return pc.gray(text);
      if (lower === 'interrupted') return pc.magenta(text);
    }

    if (colName.includes('pass_rate') || colName.includes('pass_ratio')) {
      const num = parseFloat(text);
      if (!isNaN(num)) {
        if (num >= 95) return pc.green(text);
        if (num >= 80) return pc.yellow(text);
        return pc.red(text);
      }
    }

    if (colName === 'failed' || colName.includes('fail')) {
      const num = parseInt(text, 10);
      if (num > 0) return pc.red(text);
      return pc.dim(text);
    }

    if (colName === 'passed' || colName.includes('pass')) {
      const num = parseInt(text, 10);
      if (num > 0) return pc.green(text);
      return pc.dim(text);
    }

    if (colName.includes('timed') || colName.includes('flaky') || colName.includes('interrupted')) {
      const num = parseInt(text, 10);
      if (num > 0) return pc.yellow(text);
      return pc.dim(text);
    }

    if (colName.endsWith('_at') || colName === 'started_at') {
      return pc.dim(text);
    }

    return text;
  };

  const formatDataRow = (cells) => {
    const formattedCells = cells.map((cell, i) => {
      const s = String(cell);
      const w = widths[i];
      const padded = isNumericColumn[i] ? s.padStart(w) : s.padEnd(w);
      return colorizeCell(padded, i);
    });

    const vBar = pc.dim('│');
    return `${vBar} ${formattedCells.join(` ${vBar} `)} ${vBar}`;
  };

  const topBorder = pc.dim(`┌${widths.map((w) => '─'.repeat(w + 2)).join('┬')}┐`);
  const headerSeparator = pc.dim(`├${widths.map((w) => '─'.repeat(w + 2)).join('┼')}┤`);
  const rowSeparator = pc.dim(`├${widths.map((w) => '─'.repeat(w + 2)).join('┼')}┤`);
  const bottomBorder = pc.dim(`└${widths.map((w) => '─'.repeat(w + 2)).join('┴')}┘`);

  console.log(topBorder);
  console.log(formatHeaderRow(wrappedHeaders.map((lines) => lines[0])));

  if (hasHeaderLine2) {
    console.log(formatHeaderRow(wrappedHeaders.map((lines) => lines[1])));
  }

  console.log(headerSeparator);

  if (stringRows.length === 0) {
    const totalInnerWidth = widths.reduce((sum, w) => sum + w + 3, 0) - 1;
    const msg =
      emptyMessage.length > totalInnerWidth - 2
        ? emptyMessage.slice(0, totalInnerWidth - 5) + '...'
        : emptyMessage;

    const vBar = pc.dim('│');
    console.log(`${vBar}${padCenter(pc.dim(msg), totalInnerWidth)}${vBar}`);
  } else {
    let isFirst = true;

    for (const row of stringRows) {
      if (!isFirst) {
        console.log(rowSeparator);
      }

      isFirst = false;

      const wrappedCells = row.map((cell, i) => {
        const origCol = i > 0 ? columns[i - 1] : '';
        return wrapCell2Lines(cell, widths[i], origCol);
      });
      const hasLine2 = wrappedCells.some((lines) => lines[1].length > 0);

      const line1Cells = wrappedCells.map((lines) => lines[0]);
      console.log(formatDataRow(line1Cells));

      if (hasLine2) {
        const line2Cells = wrappedCells.map((lines) => lines[1]);
        console.log(formatDataRow(line2Cells));
      }
    }
  }

  console.log(bottomBorder);

  const total = typeof totalCount === 'number' ? totalCount : rows.length;
  const label = total === 1 ? entityName.replace(/s$/, '') : entityName;

  if (typeof totalCount === 'number' && totalCount > rows.length) {
    const endIdx = offset + rows.length;
    console.log(
      pc.dim(`Showing ${offset + 1}-${endIdx} of ${totalCount} ${label}.`) +
        pc.dim(` (Use --all or --limit <N> to show more)`)
    );
  } else {
    console.log(pc.dim(`Total ${total} ${label}.`));
  }
}

/**
 * Handles pagination over large tabular datasets across interactive and non-interactive environments.
 *
 * @param {object} table - Object containing columns array and rows array.
 * @param {string[]} table.columns - Column field names.
 * @param {Record<string, unknown>[]} table.rows - Full dataset rows.
 * @param {string} [emptyMessage='No records found.'] - Fallback message.
 * @param {string} [entityName='records'] - Plural entity name.
 * @param {object} [options] - Pagination options.
 * @param {number} [options.pageSize=25] - Default number of records per page.
 * @param {boolean} [options.all=false] - If true, show all records without paging.
 * @param {number} [options.limit] - Explicit record limit requested by the user.
 * @param {boolean} [options.interactive=false] - Whether running in interactive menu mode.
 * @param {boolean} [options.fromMenu=false] - Whether invoked from the parent interactive menu.
 * @returns {Promise<void>}
 */
export async function printPaginatedTable(
  { columns, rows },
  emptyMessage = 'No records found.',
  entityName = 'records',
  options = {}
) {
  if (!rows || rows.length === 0) {
    printTable({ columns, rows: [] }, emptyMessage, entityName);
    return;
  }

  const { pageSize = 25, all = false, limit, interactive = false, fromMenu = false } = options;

  // In non-interactive/CI mode: print and return
  if (!interactive && !(process.stdin.isTTY && process.stdout.isTTY)) {
    const pageRows =
      all || (limit !== undefined && limit >= rows.length)
        ? rows
        : rows.slice(0, limit || pageSize);
    printTable({ columns, rows: pageRows }, emptyMessage, entityName, {
      totalCount: rows.length,
    });
    return;
  }

  // Interactive pagination loop
  let currentOffset = 0;

  while (currentOffset < rows.length) {
    const isFirstBatch = currentOffset === 0;
    const remainingBeforeBatch = rows.length - currentOffset;
    const batchSize =
      isFirstBatch && (all || (limit !== undefined && limit >= rows.length))
        ? rows.length
        : limit !== undefined
          ? Math.min(limit, remainingBeforeBatch)
          : Math.min(pageSize, remainingBeforeBatch);

    const currentRows = rows.slice(currentOffset, currentOffset + batchSize);
    printTable({ columns, rows: currentRows }, emptyMessage, entityName, {
      offset: currentOffset,
      totalCount: rows.length,
    });

    currentOffset += currentRows.length;
    const remaining = rows.length - currentOffset;

    const optionsList = [];
    if (remaining > 0) {
      const nextBatchSize = Math.min(pageSize, remaining);
      optionsList.push(
        {
          value: 'next',
          label: `Next ${nextBatchSize}`,
          hint: `Show items ${currentOffset + 1} to ${currentOffset + nextBatchSize}`,
        },
        {
          value: 'all',
          label: `Show All Remaining (${remaining})`,
          hint: `Display all ${rows.length} ${entityName} at once`,
        }
      );
    }

    optionsList.push(
      {
        value: 'export',
        label: `Export to CSV`,
        hint: `Save dataset (${rows.length} ${entityName}) to CSV file`,
      },
      fromMenu
        ? { value: 'done', label: `← Finish & Back`, hint: `Return to menu` }
        : { value: 'done', label: `Done / Exit`, hint: `Return to terminal` }
    );

    const message =
      remaining > 0
        ? `Paging: ${remaining} more ${entityName} available. ${pc.dim(fromMenu ? '(Esc to finish & go back)' : '(Esc to exit)')}`
        : `Actions for ${rows.length} ${entityName}: ${pc.dim(fromMenu ? '(Esc to finish & go back)' : '(Esc to exit)')}`;

    const action = await clack.select({
      message,
      options: optionsList,
    });

    if (clack.isCancel(action) || action === 'done') {
      break;
    }

    if (action === 'export') {
      const defaultFilename = generateExportFilename(entityName.replace(/\s+/g, '-'));
      exportTableToCsv({ columns, rows }, defaultFilename);
      break;
    }

    if (action === 'all') {
      const remainingRows = rows.slice(currentOffset);
      printTable({ columns, rows: remainingRows }, emptyMessage, entityName, {
        offset: currentOffset,
        totalCount: rows.length,
      });
      break;
    }
  }
}

/**
 * Exports a tabular dataset to an RFC 4180 compliant CSV file on disk.
 *
 * @param {object} table - Object containing columns array and rows array.
 * @param {string[]} table.columns - Column field names.
 * @param {Record<string, unknown>[]} table.rows - Table rows to export.
 * @param {string} [defaultFilename='export.csv'] - Auto-generated fallback file name.
 * @param {string} [targetPath] - User-specified destination file path.
 * @param {string} [historyDir='zen-report'] - Report/history directory name.
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @returns {string} Absolute path to the generated CSV file.
 */
export function exportTableToCsv(
  { columns, rows },
  defaultFilename = 'export.csv',
  targetPath = undefined,
  historyDir = getReportOutputDir(),
  cwd = process.cwd()
) {
  if (!columns || columns.length === 0) {
    throw new Error('Cannot export table: no columns provided.');
  }

  const exportColumns = [
    {
      header: 'Sr. No.',
      getValue: (_item, idx) => idx + 1,
    },
    ...columns.map((c) => {
      let header = c;
      if (header === 'last_seen_at') {
        header = 'Last Run At';
      } else if (header.endsWith('_ms')) {
        header = header.slice(0, -3);
      } else {
        header = header.replace('_ms_', '_');
      }

      const formattedHeader = toProperCase(header);

      return {
        header: formattedHeader,
        getValue: (item) => {
          const val = item && c in item ? item[c] : null;
          if (val === null || val === undefined) return '';
          if (c.includes('ms')) return formatDuration(val);
          if (c.endsWith('_at') || val instanceof Date) return formatIsoDate(val);
          return val;
        },
      };
    }),
  ];

  const csvContent = exportToCsvString(rows || [], exportColumns);

  let outPath;
  if (targetPath) {
    outPath = resolve(cwd, targetPath);
  } else {
    outPath = resolve(cwd, historyDir, defaultFilename);
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, csvContent, 'utf8');

  const relPath = relative(cwd, outPath) || outPath;
  console.log(pc.green(`✓ Exported ${rows ? rows.length : 0} records to "${relPath}"`));

  return outPath;
}

/**
 * Locates historic run JSONL files in specified runs directory. Exits process if none are found.
 *
 * @param {string} runsDirPath - Resolved path to runs directory.
 * @param {string} historyDir - Relative history directory name for user diagnostic message.
 * @returns {string[]} Array of JSONL file names.
 */
export function findRunFiles(runsDirPath, historyDir) {
  let files = [];

  try {
    files = readdirSync(runsDirPath).filter((f) => f.endsWith('.jsonl'));
  } catch {
    /* runs dir missing */
  }

  const dbPath = resolve(runsDirPath, '..', 'history.db');
  if (files.length === 0 && !existsSync(dbPath)) {
    throw new Error(`No historic runs found in "${historyDir}". Run your tests first.`);
  }

  return files;
}

/**
 * Prepares the DuckDB source view `history_src` from either `history.db` (SQLite)
 * or fallback newline-delimited JSONL files.
 *
 * @param {object} conn - Active DuckDB connection.
 * @param {string} historyDir - Output directory name.
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @returns {Promise<{ isSqlite: boolean, target: string }>} Source details.
 */
export async function setupHistorySource(conn, historyDir, cwd = process.cwd()) {
  const dbPath = resolve(cwd, historyDir, 'history.db');
  const runsGlob = `${resolve(cwd, historyDir, 'runs')}/*.jsonl`;

  if (existsSync(dbPath)) {
    // Sanitize path against control characters and quote sequences
    const sanitizedDbPath = resolve(dbPath);
    if (/[\0\r\n]/.test(sanitizedDbPath)) {
      throw new Error(`Invalid characters in SQLite database path: "${sanitizedDbPath}"`);
    }
    const escapedPath = sanitizedDbPath.replace(/'/g, "''");
    await conn.run(`ATTACH IF NOT EXISTS '${escapedPath}' AS history (TYPE SQLITE)`);
    const runsColsReader = await conn.runAndReadAll('DESCRIBE history.history_runs');
    const runsColNames = new Set(runsColsReader.getRowObjects().map((c) => String(c.column_name)));
    const execEnvSelect = runsColNames.has('execution_environment')
      ? 'r.execution_environment'
      : 'CAST(NULL AS VARCHAR) AS execution_environment';
    const testEnvSelect = runsColNames.has('test_environment')
      ? 'r.test_environment'
      : 'CAST(NULL AS VARCHAR) AS test_environment';
    await conn.run(`CREATE OR REPLACE VIEW history_src AS
      SELECT
        r.run_id,
        r.run_name,
        r.executor_name,
        r.executor_email,
        r.project_id,
        r.project_name,
        r.started_at,
        r.ended_at,
        r.run_duration_ms,
        r.run_sequential_duration_ms,
        r.run_total,
        r.run_passed,
        r.run_flaky,
        r.run_failed,
        r.run_skipped,
        r.run_timed_out,
        r.run_interrupted,
        r.run_workers,
        r.run_projects,
        r.step_assertions,
        r.step_actions,
        r.step_network,
        r.step_hooks,
        r.step_waits,
        r.step_others,
        r.git_branch,
        r.git_commit,
        r.git_commit_full,
        ${execEnvSelect},
        ${testEnvSelect},
        t.file,
        t.suite,
        t.title,
        t.project,
        t.status,
        t.duration_ms,
        t.attempts,
        t.failed_attempts,
        t.passed_on_retry,
        t.error_message,
        t.error_stack,
        t.error_file,
        t.error_line,
        t.tags
      FROM history.history_runs r
      LEFT JOIN history.history_test_cases t ON r.run_id = t.run_id
    `);
    return { isSqlite: true, target: dbPath };
  } else {
    const escapedGlob = runsGlob.replace(/'/g, "''");
    await conn.run(
      `CREATE OR REPLACE VIEW history_src_raw AS SELECT * FROM read_json('${escapedGlob}', format='newline_delimited', union_by_name=true)`
    );
    const colsReader = await conn.runAndReadAll('DESCRIBE history_src_raw');
    const colNames = new Set(colsReader.getRowObjects().map((c) => String(c.column_name)));
    const extraCols = ['project_id', 'execution_environment', 'test_environment']
      .filter((col) => !colNames.has(col))
      .map((col) => `, CAST(NULL AS VARCHAR) AS ${col}`)
      .join('');
    await conn.run(
      `CREATE OR REPLACE VIEW history_src AS SELECT *${extraCols} FROM history_src_raw`
    );
    return { isSqlite: false, target: runsGlob };
  }
}

/**
 * Initializes and connects to DuckDB in-memory database instance.
 *
 * @returns {Promise<object>} Active DuckDB connection instance.
 */
export async function openDuckDb() {
  try {
    const { DuckDBConnection } = await import('@duckdb/node-api');

    return await DuckDBConnection.create();
  } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND' || e?.code === 'MODULE_NOT_FOUND') {
      throw new Error(
        '@duckdb/node-api is not installed. Install it to use "zr history":\n  npm i -D @duckdb/node-api',
        { cause: e }
      );
    }

    throw e;
  }
}

/**
 * Executes a DuckDB query and formats query results into columns and JS row objects.
 *
 * @param {object} conn - Active DuckDB connection.
 * @param {string} sql - SQL query string to execute.
 * @param {unknown[]} [params] - Query parameters.
 * @returns {Promise<{ columns: string[], rows: Record<string, unknown>[] }>} Formatted query result.
 */
export async function runQuery(conn, sql, params) {
  const reader = await conn.runAndReadAll(sql, params);
  const columns = reader.columnNames();
  const rawRows = reader.getRowsJS();
  const rows = rawRows.map((r) => {
    const obj = {};

    columns.forEach((c, i) => {
      let v = r[i];
      if (typeof v === 'bigint') v = Number(v);
      obj[c] = v ?? null;
    });

    return obj;
  });

  return { columns, rows };
}

/**
 * Builds SQL predicate fragments and bound parameters for shared `HistoryFilterOptions` fields.
 *
 * @param {object} [filters={}] - History scope filter options.
 * @param {string} [filters.projectId] - Exact project identifier filter.
 * @param {string} [filters.executionEnvironment] - Exact execution environment filter.
 * @param {string} [filters.testEnvironment] - Exact test environment filter.
 * @returns {{ clauses: string[], params: unknown[] }} SQL predicate fragments and bound parameters.
 */
export function historyScopeClause(filters = {}) {
  const clauses = [];
  const params = [];

  if (filters.projectId !== undefined) {
    clauses.push('project_id = ?');
    params.push(filters.projectId);
  }

  if (filters.executionEnvironment !== undefined) {
    clauses.push('execution_environment = ?');
    params.push(filters.executionEnvironment);
  }

  if (filters.testEnvironment !== undefined) {
    clauses.push('test_environment = ?');
    params.push(filters.testEnvironment);
  }

  return { clauses, params };
}

/**
 * Scopes a `history_src` DuckDB query to a specific `project_id` and/or environment filters when provided.
 *
 * @param {string} sql - Base SQL query referencing `history_src`.
 * @param {string | object | undefined} projectIdOrFilters - Optional project identifier string or `HistoryFilterOptions`.
 * @returns {{ sql: string, params: unknown[] }} Scoped SQL and bound parameters.
 */
export function scopeHistorySql(sql, projectIdOrFilters) {
  const filters = normalizeHistoryFilters(projectIdOrFilters);
  const { clauses, params } = historyScopeClause(filters);
  if (clauses.length === 0) return { sql, params: [] };
  return {
    sql: sql.replace(
      /\bFROM history_src\b/g,
      `FROM (SELECT * FROM history_src WHERE ${clauses.join(' AND ')}) AS history_src`
    ),
    params,
  };
}

export const SRC = 'history_src';
export const RUNS_SQL = `SELECT DISTINCT
  run_name,
  coalesce(executor_name, executor_email, '') AS executed_by,
  coalesce(git_branch, '') AS branch,
  CASE
    WHEN run_workers IS NOT NULL AND run_workers > 1 THEN 'Parallel (' || run_workers || ')'
    ELSE 'Serial'
  END AS mode,
  started_at,
  run_duration_ms AS duration_ms,
  count(DISTINCT file) AS files,
  run_total AS tests,
  run_passed AS passed,
  coalesce(run_flaky, 0) AS flaky,
  run_failed AS failed,
  run_skipped AS skipped,
  run_timed_out AS timed_out,
  run_interrupted AS interrupted,
  CASE
    WHEN run_total = 0 THEN '0%'
    WHEN run_passed < run_total AND (100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) >= 99.5 THEN cast(floor(100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) as int) || '%'
    WHEN (run_passed + coalesce(run_flaky, 0)) > 0 AND (100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) <= 0.5 THEN cast(ceil(100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) as int) || '%'
    ELSE cast(round(100.0 * (run_passed + coalesce(run_flaky, 0)) / run_total) as int) || '%'
  END AS pass_rate
FROM ${SRC}
GROUP BY
  run_name,
  executor_name,
  executor_email,
  git_branch,
  run_workers,
  started_at,
  run_duration_ms,
  run_total,
  run_passed,
  run_flaky,
  run_failed,
  run_skipped,
  run_timed_out,
  run_interrupted
ORDER BY started_at DESC`;
export const FLAKY_SQL = `SELECT suite, file, title, project, count(*) FILTER (status IN ('failed', 'timedOut')) AS failed_runs, count(*) FILTER (status = 'passed') AS passed_runs, sum(passed_on_retry) AS recovered_by_retry, count(*) AS total_runs, max(started_at) FILTER (status IN ('failed', 'timedOut') OR passed_on_retry > 0) AS last_flaky_at, max(started_at) AS last_seen_at FROM ${SRC} GROUP BY suite, file, title, project HAVING (failed_runs > 0 AND passed_runs > 0) OR sum(passed_on_retry) > 0 ORDER BY failed_runs DESC, passed_runs DESC`;
export const REGRESSIONS_SQL = `WITH run_tests AS (SELECT run_id, run_name, suite, file, title, project, max(started_at) AS started_at, CASE WHEN count(*) FILTER (status = 'failed') > 0 THEN 'failed' WHEN count(*) FILTER (status = 'timedOut') > 0 THEN 'timedOut' WHEN count(*) FILTER (status = 'interrupted') > 0 THEN 'interrupted' WHEN count(*) FILTER (status = 'skipped') > 0 THEN 'skipped' ELSE 'passed' END AS status FROM ${SRC} GROUP BY run_id, run_name, suite, file, title, project), ordered AS (SELECT run_id, run_name, started_at, suite, file, title, project, status, row_number() OVER (PARTITION BY suite, file, title, project ORDER BY started_at, run_id) AS seq FROM run_tests), regressions AS (SELECT b.run_name AS regressed_in, b.started_at AS regressed_at, b.suite AS suite, b.file AS file, b.title AS title, b.project AS project FROM ordered b JOIN ordered a ON a.suite = b.suite AND a.file = b.file AND a.title = b.title AND a.project = b.project AND b.seq = a.seq + 1 WHERE a.status = 'passed' AND b.status IN ('failed', 'timedOut', 'interrupted')), latest AS (SELECT run_id, run_name, started_at, status, suite, file, title, project, row_number() OVER (PARTITION BY suite, file, title, project ORDER BY started_at DESC, run_id DESC) AS rn FROM run_tests) SELECT r.suite, r.file, r.title, r.project, r.regressed_in, r.regressed_at, l.status AS last_status, l.started_at AS last_run_at FROM (SELECT r.*, row_number() OVER (PARTITION BY suite, file, title, project ORDER BY regressed_at DESC) AS rn FROM regressions r) r JOIN latest l ON l.suite = r.suite AND l.file = r.file AND l.title = r.title AND l.project = r.project AND l.rn = 1 WHERE r.rn = 1 ORDER BY l.started_at DESC`;
export const SLOW_SQL = `SELECT suite, file, title, project, round(avg(duration_ms), 1) AS avg_duration_ms, max(duration_ms) AS max_duration_ms, arg_max(duration_ms, started_at) AS last_duration_ms, max(started_at) AS last_run_at, arg_max(status, started_at) AS last_run_status, count(*) AS runs FROM ${SRC} GROUP BY suite, file, title, project ORDER BY avg(duration_ms) DESC LIMIT ?`;
export const TREND_SQL = `WITH ordered AS (
  SELECT
    run_id,
    run_name,
    started_at,
    run_total,
    run_passed,
    run_failed,
    round(100.0 * (run_passed + coalesce(run_flaky, 0)) / nullif(run_total, 0), 1) AS pass_rate
  FROM ${SRC}
  GROUP BY run_id, run_name, started_at, run_total, run_passed, run_flaky, run_failed
),
with_diff AS (
  SELECT
    *,
    round(pass_rate - lag(pass_rate) OVER (ORDER BY started_at ASC, run_id ASC), 1) AS diff
  FROM ordered
)
SELECT
  run_name,
  started_at,
  run_total AS total,
  run_passed AS passed,
  run_failed AS failed,
  pass_rate,
  CASE
    WHEN diff > 0 THEN '+' || diff || '%'
    WHEN diff < 0 THEN diff || '%'
    ELSE '-'
  END AS delta
FROM with_diff
ORDER BY started_at ASC, run_id ASC`;
export const DURATION_TREND_SQL = `WITH grouped AS (
  SELECT
    run_id,
    run_name,
    started_at,
    run_duration_ms AS duration_ms
  FROM ${SRC}
  GROUP BY run_id, run_name, started_at, run_duration_ms
  ORDER BY started_at ASC, run_id ASC
)
SELECT
  run_name,
  started_at,
  duration_ms,
  duration_ms - lag(duration_ms) OVER (ORDER BY started_at ASC, run_id ASC) AS raw_delta
FROM grouped
ORDER BY started_at ASC, run_id ASC`;
export const FILES_SQL = `SELECT run_id, started_at, file, count(*) AS total, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) = 0) AS passed, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) > 0) AS flaky, count(*) FILTER (status = 'failed') AS failed, count(*) FILTER (status = 'timedOut') AS timed_out, count(*) FILTER (status = 'interrupted') AS interrupted, count(*) FILTER (status = 'skipped') AS skipped FROM ${SRC} WHERE file IS NOT NULL AND file != '' GROUP BY run_id, started_at, file ORDER BY started_at ASC, file ASC`;
const FILES_SUMMARY_SELECT = `SELECT file, count(DISTINCT run_id) AS runs, count(*) AS total_tests, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) = 0) AS passed, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) > 0) AS flaky, count(*) FILTER (status = 'failed') AS failed, count(*) FILTER (status = 'timedOut') AS timed_out, count(*) FILTER (status = 'interrupted') AS interrupted, count(*) FILTER (status = 'skipped') AS skipped, round(100.0 * count(*) FILTER (status = 'passed') / nullif(count(*), 0), 1) AS pass_rate FROM ${SRC} WHERE file IS NOT NULL AND file != ''`;

/**
 * Appends optional project/file/run-id equality filters to a summary select query.
 *
 * @param {string} baseSql - Base select query ending before GROUP BY.
 * @param {object} [filters={}] - Filter options.
 * @param {string} [filters.projectId] - Exact project identifier filter.
 * @param {string} [filters.executionEnvironment] - Exact execution environment filter.
 * @param {string} [filters.testEnvironment] - Exact test environment filter.
 * @param {string} [filters.projectName] - Exact runner project name filter.
 * @param {string} [filters.file] - Exact spec file path filter.
 * @param {string} [filters.runId] - Exact run id filter.
 * @returns {{ sql: string, params: unknown[] }} Filtered query and bound parameters.
 */
function appendSummaryFilters(baseSql, filters = {}) {
  const { clauses, params } = historyScopeClause(filters);

  if (filters.projectName !== undefined) {
    clauses.push('project = ?');
    params.push(filters.projectName);
  }

  if (filters.file !== undefined) {
    clauses.push('file = ?');
    params.push(filters.file);
  }

  if (filters.runId !== undefined) {
    clauses.push('run_id = ?');
    params.push(filters.runId);
  }

  if (clauses.length === 0) return { sql: baseSql, params };

  return { sql: `${baseSql} AND ${clauses.join(' AND ')}`, params };
}

/**
 * Builds the per-spec-file cross-run summary query with optional filters.
 *
 * @param {object} [filters={}] - Filter options.
 * @param {string} [filters.projectId] - Exact project identifier filter.
 * @param {string} [filters.executionEnvironment] - Exact execution environment filter.
 * @param {string} [filters.testEnvironment] - Exact test environment filter.
 * @param {string} [filters.projectName] - Exact runner project name filter.
 * @param {string} [filters.file] - Exact spec file path filter.
 * @param {string} [filters.runId] - Exact run id filter.
 * @returns {{ sql: string, params: unknown[] }} Query and bound parameters.
 */
export function buildFilesSummarySql(filters = {}) {
  const { sql, params } = appendSummaryFilters(FILES_SUMMARY_SELECT, filters);
  return { sql: `${sql} GROUP BY file ORDER BY total_tests DESC`, params };
}
export const TESTS_SQL = `SELECT run_id, started_at, suite, file, title, project, count(*) AS total, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) = 0) AS passed, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) > 0) AS flaky, count(*) FILTER (status = 'failed') AS failed, count(*) FILTER (status = 'timedOut') AS timed_out, count(*) FILTER (status = 'interrupted') AS interrupted, count(*) FILTER (status = 'skipped') AS skipped, round(avg(duration_ms), 1) AS avg_duration_ms FROM ${SRC} WHERE title IS NOT NULL AND title != '' GROUP BY run_id, started_at, suite, file, title, project ORDER BY started_at ASC, file ASC, title ASC`;
const TESTS_SUMMARY_SELECT = `SELECT suite, file, title, project, count(DISTINCT run_id) AS runs, count(*) AS total_executions, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) = 0) AS passed, count(*) FILTER (status = 'passed' AND coalesce(passed_on_retry, 0) > 0) AS flaky, count(*) FILTER (status = 'failed') AS failed, count(*) FILTER (status = 'timedOut') AS timed_out, count(*) FILTER (status = 'interrupted') AS interrupted, count(*) FILTER (status = 'skipped') AS skipped, round(avg(duration_ms) FILTER (status != 'skipped'), 1) AS avg_duration_ms, round(100.0 * count(*) FILTER (status = 'passed') / nullif(count(*), 0), 1) AS pass_rate FROM ${SRC} WHERE title IS NOT NULL AND title != ''`;

/**
 * Builds the per-test cross-run summary query with optional filters.
 *
 * @param {object} [filters={}] - Filter options.
 * @param {string} [filters.projectId] - Exact project identifier filter.
 * @param {string} [filters.executionEnvironment] - Exact execution environment filter.
 * @param {string} [filters.testEnvironment] - Exact test environment filter.
 * @param {string} [filters.projectName] - Exact runner project name filter.
 * @param {string} [filters.file] - Exact spec file path filter.
 * @param {string} [filters.runId] - Exact run id filter.
 * @returns {{ sql: string, params: unknown[] }} Query and bound parameters.
 */
export function buildTestsSummarySql(filters = {}) {
  const { sql, params } = appendSummaryFilters(TESTS_SUMMARY_SELECT, filters);
  return {
    sql: `${sql} GROUP BY suite, file, title, project ORDER BY total_executions DESC`,
    params,
  };
}
