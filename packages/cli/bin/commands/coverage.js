import { existsSync } from 'fs';
import { resolve } from 'path';
import {
  RemoteHistoryStore,
  SqliteHistoryStore,
  generateCoverageReports,
  getReportOutputDir,
  loadZenConfig,
  mergeCoverageReports,
  readCoverageReportFile,
  resolveCoverageOptions,
  resolveHistoryDbPath,
  resolvePostRunCoveragePayload,
  runNodeTestsWithCoverage,
} from '../../dist/index.js';
import { getFlagValue, resolveRemoteBrowseOnce } from './common/config.js';

const VALID_FORMATS = new Set(['cli', 'markdown', 'html', 'json']);

/**
 * Parses comma-separated or repeated `--format` CLI flags into an array of format names.
 *
 * @param {string[]} args - Raw CLI argument list.
 * @returns {string[] | undefined} Parsed coverage formats, or undefined when omitted.
 */
function parseFormatsFlag(args) {
  const raw = getFlagValue(args, '--format');
  if (!raw) return undefined;
  const formats = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const fmt of formats) {
    if (!VALID_FORMATS.has(fmt)) {
      throw new Error(
        `Unknown coverage format "${fmt}". Expected comma-separated values from: cli, markdown, html, json.`
      );
    }
  }
  return formats.length > 0 ? formats : undefined;
}

/**
 * Loads resolved coverage settings from `zen.config.ts`/`.js` in `cwd`.
 *
 * @param {string} cwd - Current working directory.
 * @returns {object} Resolved coverage configuration object (possibly empty).
 */
function loadConfiguredCoverage(cwd) {
  const raw = loadZenConfig(cwd, cwd);
  if (!raw?.coverage) return {};
  return resolveCoverageOptions(raw.coverage).coverage ?? {};
}

/**
 * Handles `zr coverage report`: reads a canonical `coverage-final.json` and emits
 * formatted coverage outputs (`cli`, `json`, `html`, `markdown`).
 *
 * @param {string[]} args - Subcommand arguments.
 * @param {string} cwd - Current working directory.
 * @returns {Promise<void>}
 */
async function handleCoverageReport(args, cwd) {
  const cfg = loadConfiguredCoverage(cwd);
  const inputFlag = getFlagValue(args, '--input');
  const outputFlag = getFlagValue(args, '--output');
  const formats = parseFormatsFlag(args) ?? cfg.formats ?? ['cli', 'html', 'json'];
  const outputDir = resolve(cwd, outputFlag || cfg.outputDir || 'coverage');

  const payload = inputFlag
    ? readCoverageReportFile(resolve(cwd, inputFlag))
    : resolvePostRunCoveragePayload({ ...cfg, enabled: true }, cwd, 'zen-report');

  if (!payload) {
    throw new Error(
      `No valid coverage-final.json found${inputFlag ? ` at ${inputFlag}` : ''}. Run tests with coverage enabled or pass --input <path>.`
    );
  }

  generateCoverageReports({
    report: payload,
    formats,
    outputDir,
    rootDir: cwd,
  });
}

/**
 * Handles `zr coverage merge`: combines multiple `coverage-final.json` files into a single report.
 *
 * @param {string[]} args - Subcommand arguments containing input JSON file paths and flags.
 * @param {string} cwd - Current working directory.
 * @returns {Promise<void>}
 */
async function handleCoverageMerge(args, cwd) {
  const cfg = loadConfiguredCoverage(cwd);
  const outputFlag = getFlagValue(args, '--output');
  const formats = parseFormatsFlag(args) ?? cfg.formats ?? ['cli', 'json', 'html'];
  const outputDir = resolve(cwd, outputFlag || cfg.outputDir || 'coverage-merged');

  const inputFiles = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--output' || arg === '--format') {
      i++;
      continue;
    }
    if (!arg.startsWith('-')) {
      inputFiles.push(arg);
    }
  }

  if (inputFiles.length === 0) {
    throw new Error('Usage: npx zr coverage merge <file1.json> <file2.json> [--output <dir>]');
  }

  const reports = [];
  for (const rel of inputFiles) {
    const abs = resolve(cwd, rel);
    const parsed = readCoverageReportFile(abs);
    if (!parsed) {
      throw new Error(`Invalid or missing coverage report file: ${abs}`);
    }
    reports.push(parsed);
  }

  const merged = mergeCoverageReports(reports, {
    thresholds: cfg.thresholds ?? null,
  });

  generateCoverageReports({
    report: merged,
    formats,
    outputDir,
    rootDir: cwd,
    name: 'Merged Coverage Report',
  });
}

/**
 * Handles `zr coverage upload`: persists a `coverage-final.json` report to local SQLite
 * or a remote Zen Server for an existing run ID.
 *
 * @param {string[]} args - Subcommand arguments (`<runId>`, `--input`, `--remote`, etc.).
 * @param {string} cwd - Current working directory.
 * @returns {Promise<void>}
 */
async function handleCoverageUpload(args, cwd) {
  const cfg = loadConfiguredCoverage(cwd);
  const inputFlag = getFlagValue(args, '--input');
  const historyDir = getFlagValue(args, '--history-dir') || getReportOutputDir(cwd) || 'zen-report';
  const isRemote = args.includes('--remote');

  let runId;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (
      arg === '--input' ||
      arg === '--history-dir' ||
      arg === '--server-url' ||
      arg === '--api-key' ||
      arg === '--project-id'
    ) {
      i++;
      continue;
    }
    if (!arg.startsWith('-')) {
      runId = arg;
      break;
    }
  }

  if (!runId) {
    throw new Error(
      'Usage: npx zr coverage upload <runId> [--input <coverage-final.json>] [--remote]'
    );
  }

  const payload = inputFlag
    ? readCoverageReportFile(resolve(cwd, inputFlag))
    : resolvePostRunCoveragePayload({ ...cfg, enabled: true }, cwd, historyDir);

  if (!payload) {
    throw new Error(`No valid coverage-final.json found${inputFlag ? ` at ${inputFlag}` : ''}.`);
  }

  if (isRemote) {
    const { remoteConfig, missing } = resolveRemoteBrowseOnce(args, cwd, historyDir);
    if (!remoteConfig) {
      throw new Error(`Cannot upload coverage to remote server: missing ${missing.join(' and ')}.`);
    }
    const store = new RemoteHistoryStore({ ...remoteConfig, outputDir: historyDir });
    try {
      await store.saveCoverage(runId, payload);
      console.log(`✓ Uploaded coverage (${payload.files.length} files) for run "${runId}".`);
    } finally {
      await store.close();
    }
    return;
  }

  const zenConfig = loadZenConfig(cwd, cwd);
  const dbPath = resolveHistoryDbPath(cwd, resolve(cwd, historyDir), zenConfig?.history);
  if (!existsSync(dbPath)) {
    throw new Error(`Local history database not found at ${dbPath}.`);
  }
  const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
  try {
    await store.saveCoverage(runId, payload);
    console.log(
      `✓ Saved coverage (${payload.files.length} files) for run "${runId}" in ${dbPath}.`
    );
  } finally {
    await store.close();
  }
}

/**
 * Handles `zr coverage node`: runs `node --test` with `NODE_V8_COVERAGE` and emits
 * formatted coverage reports honoring `zen.config` coverage settings.
 *
 * @param {string[]} args - Arguments forwarded to `node --test`.
 * @param {string} cwd - Current working directory.
 * @returns {Promise<void>}
 */
async function handleCoverageNode(args, cwd) {
  const cfg = loadConfiguredCoverage(cwd);
  const { exitCode } = await runNodeTestsWithCoverage({
    cwd,
    rootDir: cwd,
    outputDir: cfg.outputDir ?? 'coverage',
    formats: cfg.formats ?? ['cli', 'json', 'html'],
    include: cfg.include,
    exclude: cfg.exclude,
    thresholds: cfg.thresholds,
    testArgs: args,
  });
  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
}

/**
 * Dispatches `zr coverage <subcommand>` commands.
 *
 * @param {string[]} args - Arguments after `coverage`.
 * @param {string} cwd - Current working directory.
 * @returns {Promise<void>}
 */
export async function handleCoverage(args, cwd) {
  const sub = args[0] || 'report';
  const rest = args.slice(1);

  if (sub === 'report') {
    await handleCoverageReport(rest, cwd);
  } else if (sub === 'merge') {
    await handleCoverageMerge(rest, cwd);
  } else if (sub === 'upload') {
    await handleCoverageUpload(rest, cwd);
  } else if (sub === 'node') {
    await handleCoverageNode(rest, cwd);
  } else {
    throw new Error(
      `Unknown coverage subcommand "${sub}". Expected: report, merge, upload, or node.`
    );
  }
}
