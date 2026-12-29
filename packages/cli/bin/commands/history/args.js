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

/** Flags across history CLI commands whose next argument is a flag value rather than a positional argument. */
const VALUE_FLAGS = new Set([
  '--limit',
  '--export',
  '-e',
  '--project',
  '--project-id',
  '--project-name',
  '--window-size',
  '--execution-env',
  '--test-env',
  '--file',
  '--run-id',
  '--run-name',
  '--server-url',
  '--api-key',
  '--timeout',
  '--keep',
  '--recent',
]);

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
    if (prev && VALUE_FLAGS.has(prev)) return false;
    return true;
  });
}

/**
 * Parses and strictly validates an integer CLI option value against a lower bound, rejecting
 * missing/flag-like values, negative values below `min`, non-numeric text, and trailing junk.
 *
 * @param {string | undefined} rawValue - Raw string argument following the flag.
 * @param {string} flagName - Flag name included in error messages.
 * @param {number} min - Minimum allowed integer value (inclusive).
 * @param {string} expectedLabel - Human-readable description of the expected value.
 * @returns {number} Validated integer value.
 */
function parseIntegerFlag(rawValue, flagName, min, expectedLabel) {
  if (rawValue === undefined || rawValue.startsWith('--') || /^-[a-zA-Z]/.test(rawValue)) {
    throw new Error(`Missing value for ${flagName}`);
  }
  if (!/^\d+$/.test(rawValue)) {
    throw new Error(`Invalid value for ${flagName}: "${rawValue}". Expected ${expectedLabel}.`);
  }
  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min) {
    throw new Error(`Invalid value for ${flagName}: "${rawValue}". Expected ${expectedLabel}.`);
  }
  return parsed;
}

/**
 * Parses and strictly validates a positive integer CLI option value (such as `--limit`
 * or `--window-size`), rejecting missing values, `0`, negative numbers, non-numeric text,
 * and trailing junk.
 *
 * @param {string | undefined} rawValue - Raw string argument following the flag.
 * @param {string} [flagName='--limit'] - Flag name included in error messages.
 * @returns {number} Validated positive integer.
 */
export function parsePositiveLimit(rawValue, flagName = '--limit') {
  return parseIntegerFlag(rawValue, flagName, 1, 'a positive integer');
}

/**
 * Parses and strictly validates a non-negative integer CLI option value (such as
 * `summary --limit`), rejecting missing values, negative numbers, non-numeric text,
 * and trailing junk.
 *
 * @param {string | undefined} rawValue - Raw string argument following the flag.
 * @param {string} [flagName='--limit'] - Flag name included in error messages.
 * @returns {number} Validated non-negative integer.
 */
export function parseNonNegativeInt(rawValue, flagName = '--limit') {
  return parseIntegerFlag(rawValue, flagName, 0, 'a non-negative integer');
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

  const windowSize = parsePositiveLimit(rawWindowSize, '--window-size');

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
