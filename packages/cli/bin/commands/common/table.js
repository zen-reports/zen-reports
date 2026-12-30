import { mkdirSync, writeFileSync } from 'fs';
import { dirname, relative, resolve } from 'path';
import * as clack from '@clack/prompts';
import pc from 'picocolors';
import { exportToCsvString, formatDuration, generateExportFilename } from '@zen-reports/zen-core';
import { getReportOutputDir } from '../../../dist/index.js';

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
 * Removes ANSI escape sequences (7-bit ESC and 8-bit C1 CSI/OSC) and ASCII/C1 control
 * characters from a display string so untrusted test metadata (e.g. from remote servers)
 * cannot inject terminal codes or break table row boundaries.
 *
 * @param {string} value - Raw string value.
 * @returns {string} Sanitized single-line display string.
 */
export function stripControlChars(value) {
  let out = '';
  let i = 0;
  while (i < value.length) {
    const code = value.charCodeAt(i);
    // Strip 7-bit ESC [ ... (CSI) / ESC ] ... (OSC) and 8-bit C1 CSI (0x9b) / OSC (0x9d)
    if (code === 0x1b || code === 0x9b || code === 0x9d) {
      const isCsi = code === 0x9b || (code === 0x1b && value[i + 1] === '[');
      const isOsc = code === 0x9d || (code === 0x1b && value[i + 1] === ']');
      if (isCsi) {
        i += code === 0x9b ? 1 : 2;
        while (i < value.length) {
          const c = value.charCodeAt(i++);
          if (c >= 0x40 && c <= 0x7e) break;
        }
        continue;
      }
      if (isOsc) {
        i += code === 0x9d ? 1 : 2;
        while (i < value.length) {
          const c = value.charCodeAt(i++);
          if (c === 0x07 || c === 0x9c || (c === 0x1b && value[i] === '\\')) {
            if (c === 0x1b) i++;
            break;
          }
        }
        continue;
      }
      i += value[i + 1] !== undefined ? 2 : 1;
      continue;
    }
    if (code === 0x0a || code === 0x0d || code === 0x09) {
      out += ' ';
    } else if (code >= 0x20 && code !== 0x7f && (code < 0x80 || code > 0x9f)) {
      out += value[i];
    }
    i++;
  }
  return out;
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
 * @param {string} [options.footerHint='(Use --all or --limit <N> to show more)'] - Optional hint appended when truncated; pass `''` to omit.
 * @returns {void}
 */
export function printTable(
  { columns, rows },
  emptyMessage = 'No records found.',
  entityName = 'records',
  options = {}
) {
  if (!columns || columns.length === 0) return;

  const {
    offset = 0,
    totalCount,
    footerHint = '(Use --all or --limit <N> to show more)',
  } = options;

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

      return stripControlChars(String(cell));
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
    const hintSuffix = footerHint ? pc.dim(` ${footerHint}`) : '';
    const rangeText =
      rows.length === 0
        ? `Showing 0 of ${totalCount} ${label}.`
        : `Showing ${offset + 1}-${offset + rows.length} of ${totalCount} ${label}.`;
    console.log(pc.dim(rangeText) + hintSuffix);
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
 * @param {string} [options.exportSlug] - Optional filename slug override for CSV export.
 * @param {string} [options.cwd] - Working directory used when exporting CSV interactively.
 * @param {string} [options.outputDir] - Report/history directory used when exporting CSV interactively.
 * @param {string} [options.footerHint] - Optional truncation hint passed through to `printTable`.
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

  const {
    pageSize = 25,
    all = false,
    limit,
    interactive = false,
    fromMenu = false,
    exportSlug,
    cwd,
    outputDir,
    footerHint,
  } = options;

  if (limit === 0) {
    printTable({ columns, rows: [] }, emptyMessage, entityName, {
      totalCount: rows.length,
      footerHint,
    });
    return;
  }

  const isTty = Boolean(process.stdin.isTTY && process.stdout.isTTY);

  // In non-interactive/CI mode (or when stdin/stdout is not a TTY): print and return
  if (!interactive || !isTty) {
    if (interactive && !isTty) {
      console.warn('⚠ "--interactive" requires a TTY — falling back to non-interactive output.');
    }
    const pageRows =
      all || (limit !== undefined && limit >= rows.length)
        ? rows
        : rows.slice(0, limit || pageSize);
    printTable({ columns, rows: pageRows }, emptyMessage, entityName, {
      totalCount: rows.length,
      footerHint,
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
    if (currentRows.length === 0) {
      break;
    }
    printTable({ columns, rows: currentRows }, emptyMessage, entityName, {
      offset: currentOffset,
      totalCount: rows.length,
      footerHint,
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
      const slug = exportSlug || entityName.replace(/\s+/g, '-');
      const defaultFilename = generateExportFilename(slug);
      exportTableToCsv({ columns, rows }, defaultFilename, undefined, outputDir, cwd);
      break;
    }

    if (action === 'all') {
      const remainingRows = rows.slice(currentOffset);
      printTable({ columns, rows: remainingRows }, emptyMessage, entityName, {
        offset: currentOffset,
        totalCount: rows.length,
        footerHint,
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
