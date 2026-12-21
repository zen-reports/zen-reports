import { existsSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { getFlagValue } from '../common.js';

/**
 * Writes `history.json` and strips any legacy embedded `<script id="history-data">`
 * tag from `index.html` (if `index.html` exists).
 *
 * @param {object} historyData - Complete aggregated HistoryData payload.
 * @param {string} historyDir - Output report directory path.
 * @param {string} [cwd=process.cwd()] - Current working directory.
 * @returns {void}
 */
export function syncHistoryArtifacts(historyData, historyDir, cwd = process.cwd()) {
  const historyPath = resolve(cwd, historyDir, 'history.json');
  writeFileSync(historyPath, JSON.stringify(historyData, null, 2), 'utf8');

  const indexPath = resolve(cwd, historyDir, 'index.html');
  if (existsSync(indexPath)) {
    try {
      let html = readFileSync(indexPath, 'utf8');
      if (html.includes('<script id="history-data"')) {
        html = html.replace(
          /<script id="history-data" type="application\/json">[\s\S]*?<\/script>/,
          ''
        );
        writeFileSync(indexPath, html, 'utf8');
      }
    } catch {
      /* ignore index.html update errors */
    }
  }
}

/**
 * Parses user-provided selection string containing indices and hyphenated ranges (e.g. "1", "1-3", "2, 5-7, 10").
 *
 * @param {string} input - User input string.
 * @param {number} max - Maximum allowed 1-based index.
 * @returns {number[]} Sorted unique list of 1-based indices, or empty array if invalid.
 */
export function parseRangeSelection(input, max) {
  if (!input || !input.trim()) return [];

  const trimmed = input.trim();
  if (trimmed.toLowerCase() === 'all') {
    return Array.from({ length: max }, (_, i) => i + 1);
  }

  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const selected = new Set();

  for (const part of parts) {
    if (part.includes('-')) {
      const rangeParts = part.split('-').map((p) => p.trim());
      if (rangeParts.length !== 2) return [];
      const start = parseInt(rangeParts[0], 10);
      const end = parseInt(rangeParts[1], 10);
      if (isNaN(start) || isNaN(end) || start < 1 || end < 1 || start > max || end > max) {
        return [];
      }
      const min = Math.min(start, end);
      const high = Math.max(start, end);
      for (let i = min; i <= high; i++) {
        selected.add(i);
      }
    } else {
      const num = parseInt(part, 10);
      if (isNaN(num) || num < 1 || num > max) {
        return [];
      }
      selected.add(num);
    }
  }

  return Array.from(selected).sort((a, b) => a - b);
}

/**
 * Extracts positional arguments from a CLI argument list by excluding flags and option parameter values.
 *
 * @param {string[]} args - Raw CLI arguments.
 * @returns {string[]} Filtered positional arguments.
 */
export function extractPositionalArgs(args) {
  return args.filter((arg, idx, arr) => {
    if (arg.startsWith('-')) return false;
    const prev = arr[idx - 1];
    if (prev && (prev === '--limit' || prev === '--export' || prev === '-e')) return false;
    return true;
  });
}

/**
 * Parses the mode-agnostic history query scope options accepted by history commands
 * (`--project`, `--window-size`, `--execution-env`, `--test-env`).
 *
 * @param {string[]} args - Raw CLI arguments to scan for flag values.
 * @returns {{ projectId: string | undefined, windowSize: number | undefined, executionEnvironment: string | undefined, testEnvironment: string | undefined }} Parsed query overrides.
 */
export function parseHistoryQueryOptions(args) {
  const projectId = getFlagValue(args, '--project');
  const rawWindowSize = getFlagValue(args, '--window-size');
  const executionEnvironment = getFlagValue(args, '--execution-env');
  const testEnvironment = getFlagValue(args, '--test-env');

  if (rawWindowSize === undefined) {
    return {
      projectId: projectId || undefined,
      windowSize: undefined,
      executionEnvironment: executionEnvironment || undefined,
      testEnvironment: testEnvironment || undefined,
    };
  }

  const windowSize = Number.parseInt(rawWindowSize, 10);
  if (!Number.isFinite(windowSize) || windowSize <= 0) {
    throw new Error(
      `Invalid value for --window-size: "${rawWindowSize}". Expected a positive integer.`
    );
  }

  return {
    projectId: projectId || undefined,
    windowSize,
    executionEnvironment: executionEnvironment || undefined,
    testEnvironment: testEnvironment || undefined,
  };
}

/**
 * Parses dataset-specific filter flags (`--project-name`, `--file`, `--run-id`) used by the
 * `files` and `tests` history subcommands. Scope flags (`--project`, `--execution-env`,
 * `--test-env`) are parsed separately by `parseHistoryQueryOptions`.
 *
 * @param {string[]} args - Raw CLI arguments.
 * @returns {{ projectName: string | undefined, file: string | undefined, runId: string | undefined }} Dataset filter values.
 */
export function parseDatasetFilters(args) {
  return {
    projectName: getFlagValue(args, '--project-name'),
    file: getFlagValue(args, '--file'),
    runId: getFlagValue(args, '--run-id'),
  };
}
