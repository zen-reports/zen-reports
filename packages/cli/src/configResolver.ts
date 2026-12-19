import { execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createRequire } from 'module';
import { createJiti } from 'jiti';
import {
  DEFAULT_TEST_ENVIRONMENT,
  isPathContained,
  normalizeTheme,
  parseDarkMode,
  resolveErrorLogEnabled,
} from '@zen-reports/zen-core';
import { resolveHistoryDbPath } from './runHistoryWriter';
import { detectPackageManager } from './packageManager';
import type { HistoryConfig } from '@zen-reports/zen-core';

/**
 * Fully resolved reporter configuration shared by all Zen Reports integrations.
 */
export interface ReporterConfig {
  outputDir: string;
  isCustomOutputDir?: boolean;
  packageManager: string;
  projectName: string;
  testRunName: string;
  rawTestRunName?: string;
  /**
   * Resolved target environment under test for this run (e.g. 'staging', 'prod').
   * Precedence: `ZEN_REPORT_ENV` env var, then the `testEnvironment` option,
   * then the 'Not configured' default. Always defined.
   */
  testEnvironment: string;
  executorName?: string;
  executorEmail?: string;
  singleSummaryFile?: boolean;
  theme?: string;
  isCustomTheme?: boolean;
  darkMode: 'system' | 'light' | 'dark';
  isCustomDarkMode?: boolean;
  enableHistory: 'auto' | boolean;
  history?: HistoryConfig;
  minimalReport?: boolean;
  consoleProgress: 'auto' | 'line' | 'dot' | boolean;
  openAutomatically: 'always' | 'never' | 'on-failure-only';
  configWarnings?: string[];
  /**
   * Fatal configuration errors that make history ingestion impossible (e.g. remote
   * mode without an explicit `projectId` or API key). Reporters print these at
   * startup and throw, so the run fails fast instead of completing the tests and
   * failing ingestion at the end.
   * Only populated when history ingestion is enabled; a disabled `enableHistory`
   * (e.g. `minimalReport: true`) suppresses these errors, since ingestion would
   * not run anyway.
   */
  configErrors?: string[];
  systemNotices?: string[];
  /** Whether JSONL error logging to `outputDir` is enabled. */
  errorLog: boolean;
}

/**
 * Placeholder names commonly found in `package.json` that are not useful as a display name.
 */
const UNFRIENDLY_PROJECT_NAMES = new Set([
  'test',
  'tests',
  'testing',
  'untitled',
  'untitled project',
  'project',
  'example',
  'examples',
  'demo',
  'demo-app',
  'sample',
  'sample-project',
  'app',
  'my-app',
  'my-application',
  'my-project',
  'new-project',
  'placeholder',
  'package',
  'unknown',
  'undefined',
  'unnamed',
]);

/**
 * Decides whether a candidate project name is usable as a display name for the report.
 *
 * @param name - Candidate name to evaluate (may be empty or untrimmed).
 * @returns {boolean} True when the name is usable, false when it should be skipped.
 */
function isUsableProjectName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0) return false;
  // Scoped package names (@org/pkg) are identifiers, not friendly display names.
  if (trimmed.startsWith('@')) return false;
  // Reject pure version-like tokens (1.0.0, 0.1) that occasionally leak into `name`.
  if (/^[0-9]+(\.[0-9]+)*$/.test(trimmed)) return false;
  return !UNFRIENDLY_PROJECT_NAMES.has(trimmed.toLowerCase());
}

/**
 * Reads the `name` field of the consumer project's package.json.
 *
 * @param cwd - Consumer working directory whose `package.json` is read.
 * @returns {string} The package name, or an empty string when unavailable or not a string.
 */
function readPackageName(cwd: string): string {
  try {
    const raw = fs.readFileSync(path.join(cwd, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { name?: unknown };
    if (typeof pkg.name === 'string') return pkg.name;
  } catch {
    // package.json missing or unparsable — treat as having no name.
  }
  return '';
}

/**
 * Derives a display-friendly project name from the consumer's package.json `name`,
 * falling back to the working directory basename when the package name is unfriendly.
 * Runner-specific fallbacks (e.g. the Vitest project name) and the built-in
 * default are applied by callers when this returns `undefined`.
 *
 * @param cwd - Consumer working directory.
 * @returns {string | undefined} A usable project name, or undefined when nothing usable was found.
 */
export function deriveProjectName(cwd: string): string | undefined {
  const packageName = readPackageName(cwd);
  if (isUsableProjectName(packageName)) return packageName.trim();
  const dirName = path.basename(cwd);
  if (isUsableProjectName(dirName)) return dirName;
  return undefined;
}

/**
 * Recognized configuration keys accepted by `resolveConfig`.
 */
const KNOWN_CONFIG_KEYS = new Set([
  'outputDir',
  'projectName',
  'testRunName',
  'testEnvironment',
  'singleSummaryFile',
  'minimalReport',
  'theme',
  'darkMode',
  'enableHistory',
  'history',
  'consoleProgress',
  'openAutomatically',
  'systemNotices',
  'errorLog',
]);

/**
 * Runner-injected keys passed to reporter constructors that should be ignored
 * during unrecognized key validation (e.g. Playwright's `configDir`, `_mode`, `_commandHash`).
 */
const RUNNER_INTERNAL_KEYS = new Set(['configDir', '_mode', '_commandHash']);

/**
 * Computes Levenshtein edit distance between two strings.
 *
 * @param a - First string.
 * @param b - Second string.
 * @returns Number of single-character edits required to transform a into b.
 */
function levenshteinDistance(a: string, b: string): number {
  const an = a.length;
  const bn = b.length;
  if (an === 0) return bn;
  if (bn === 0) return an;

  const matrix: number[][] = [];
  for (let i = 0; i <= an; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= bn; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= an; i++) {
    for (let j = 1; j <= bn; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  return matrix[an][bn];
}

/**
 * Finds the closest matching configuration key for a misspelled property.
 *
 * @param input - The unrecognized property key.
 * @param candidates - Set or array of allowed property names.
 * @returns Best matching key if edit distance is within reasonable threshold (<= 3), or null.
 */
function findClosestConfigKey(input: string, candidates: Iterable<string>): string | null {
  const lowerInput = input.toLowerCase();
  let bestMatch: string | null = null;
  let minDistance = Infinity;

  for (const candidate of candidates) {
    const dist = levenshteinDistance(lowerInput, candidate.toLowerCase());
    if (dist < minDistance && dist <= 3) {
      minDistance = dist;
      bestMatch = candidate;
    }
  }

  return bestMatch;
}

/**
 * Candidate Zen Reports config file names probed in each directory, in
 * precedence order. The first existing file wins.
 */
const ZEN_CONFIG_FILENAMES = ['zen.config.ts', 'zen.config.js'];

/**
 * Validates that a loaded config value is a plain object of reporter options.
 *
 * @param value - The value exported by the config module.
 * @param filePath - Absolute path of the config file (used in error messages).
 * @returns {Record<string, unknown>} The validated options object.
 * @throws {Error} When the value is a function, a promise, an array, or otherwise not a plain object.
 */
function assertPlainZenConfig(value: unknown, filePath: string): Record<string, unknown> {
  if (typeof value === 'function') {
    throw new Error(
      `Zen Reports: ${filePath} must default-export a plain object of reporter options (e.g. { projectName: "My Project" }); functions are not supported.`
    );
  }
  if (value instanceof Promise) {
    throw new Error(
      `Zen Reports: ${filePath} resolved to a promise; top-level await is not supported. Default-export a plain object of reporter options instead.`
    );
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(
      `Zen Reports: ${filePath} must default-export a plain object of reporter options (e.g. { projectName: "My Project" }).`
    );
  }
  return value as Record<string, unknown>;
}

/**
 * Loads a JavaScript/TypeScript Zen config file (`.ts` or `.js`)
 * through jiti and validates its default export.
 *
 * @param filePath - Absolute path of the code config file.
 * @returns {Record<string, unknown>} The options object from the module's default export.
 * @throws {Error} When the module fails to load or does not default-export a plain object.
 */
function loadCodeZenConfig(filePath: string): Record<string, unknown> {
  let moduleExports: unknown;
  try {
    const jiti = createJiti(filePath);
    moduleExports = jiti(filePath);
  } catch (error) {
    throw new Error(
      `Zen Reports: failed to load ${filePath}. Fix or remove the file; its options are not used silently. ` +
        `Cause: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }

  // jiti's interop exposes ESM default exports (and CJS module.exports) under `default`.
  const value =
    typeof moduleExports === 'object' &&
    moduleExports !== null &&
    !Array.isArray(moduleExports) &&
    'default' in moduleExports
      ? (moduleExports as { default: unknown }).default
      : moduleExports;

  return assertPlainZenConfig(value, filePath);
}

/**
 * Returns the first existing file from `fileNames` in `dir`, preserving the
 * given precedence order (earlier names win).
 *
 * @param dir - Directory to probe.
 * @param fileNames - Candidate file names in precedence order.
 * @returns The absolute path of the first existing file, or `undefined` when none exist.
 */
function findFirstExistingConfigFile(dir: string, fileNames: string[]): string | undefined {
  for (const fileName of fileNames) {
    const filePath = path.join(dir, fileName);
    if (fs.existsSync(filePath)) {
      return filePath;
    }
  }
  return undefined;
}

/**
 * Loads the optional Zen Reports configuration.
 *
 * Resolution order:
 * 1. `ZEN_CONFIG_FILE` — when set, loads exactly that file (resolved against
 *    `cwd`) and skips discovery; a missing file is a hard error.
 * 2. Otherwise, probes for `zen.config.ts`/`zen.config.js` in `startDir` (first
 *    existing file wins) and walks up the parent directories towards `cwd`
 *    (inclusive).
 *
 * Configs are evaluated with jiti, so they may read `process.env` and use
 * comments or computed values; only their default export is used, and it must be
 * a plain object.
 *
 * @param startDir - Directory to probe first (e.g. the test runner config file directory).
 * @param cwd - Current working directory; walk-up never crosses above this directory.
 * @returns The parsed options object, or `null` when no config file is found.
 * @throws {Error} When `ZEN_CONFIG_FILE` points to a missing file, or a discovered config file cannot be read, parsed, or does not contain a plain object.
 */
export function loadZenConfig(
  startDir: string,
  cwd: string = process.cwd()
): Record<string, unknown> | null {
  // 1. Explicit file override — bypasses discovery entirely.
  const explicitFile = process.env.ZEN_CONFIG_FILE?.trim();
  if (explicitFile) {
    const resolved = path.resolve(cwd, explicitFile);
    if (!fs.existsSync(resolved)) {
      throw new Error(
        `Zen Reports: ZEN_CONFIG_FILE points to a file that does not exist: ${resolved}`
      );
    }
    return loadCodeZenConfig(resolved);
  }

  // 2. Walk up towards cwd, stopping at the first directory holding a config file.
  const cwdResolved = path.resolve(cwd);
  let dir = path.resolve(startDir);

  for (;;) {
    const filePath = findFirstExistingConfigFile(dir, ZEN_CONFIG_FILENAMES);
    if (filePath) {
      return loadCodeZenConfig(filePath);
    }

    if (dir === cwdResolved) {
      break;
    }
    // Stop when the walk would leave the working directory or the filesystem root.
    if (path.relative(cwdResolved, dir).startsWith('..')) {
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }

  return null;
}

/**
 * Counts the number of unique runs stored in a legacy per-run JSONL directory.
 *
 * Each `.jsonl` file is scanned for the first parseable line carrying a `run_id`;
 * unique run ids are counted so duplicated files never over-count runs. When no
 * parseable run id is found in any file, the file count is used as a fallback.
 *
 * @param runsDir - Directory containing legacy `.jsonl` run files.
 * @returns Number of unique historical runs (0 when the directory is absent or empty).
 */
export function countLegacyJsonlRuns(runsDir: string): number {
  if (!fs.existsSync(runsDir)) {
    return 0;
  }

  const files = fs.readdirSync(runsDir).filter((f) => f.endsWith('.jsonl'));
  if (files.length === 0) {
    return 0;
  }

  const runIds = new Set<string>();

  for (const file of files) {
    let content: string;
    try {
      content = fs.readFileSync(path.join(runsDir, file), 'utf8');
    } catch {
      continue;
    }

    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && (parsed as { run_id?: unknown }).run_id) {
          runIds.add(String((parsed as { run_id: unknown }).run_id));
          break;
        }
      } catch {
        /* skip corrupted line */
      }
    }
  }

  return runIds.size > 0 ? runIds.size : files.length;
}

/**
 * Resolves the next monotonic run number for a `#{N}` test run name.
 *
 * Prefers the highest number embedded in existing `history_runs` names (e.g. "#135")
 * so numbers stay monotonic after pruning; falls back to the stored run count, then
 * to the unique run ids in legacy `.jsonl` files.
 *
 * @param cwd - Current working directory.
 * @param outputDir - Report output directory (relative or absolute).
 * @param history - User history configuration, if any.
 * @returns Next run number to embed in the test run name (minimum 1).
 */
export function resolveRunNumber(cwd: string, outputDir: string, history?: HistoryConfig): number {
  try {
    const dbPath = resolveHistoryDbPath(cwd, path.resolve(cwd, outputDir), history);

    if (fs.existsSync(dbPath)) {
      try {
        const req = createRequire(import.meta.url);
        const sqlite = req('node:sqlite');
        if (sqlite && typeof sqlite.DatabaseSync === 'function') {
          const db = new sqlite.DatabaseSync(dbPath, { open: true, readOnly: true });
          try {
            const countRow = db.prepare('SELECT COUNT(*) as count FROM history_runs').get() as
              { count: number } | undefined;
            const totalCount = countRow && typeof countRow.count === 'number' ? countRow.count : 0;

            let maxNumberFound = 0;

            // Find the maximum existing run number embedded in run_name (e.g., "#135" or "Run 135")
            // so numbers remain strictly monotonic even after pruning/deleting older runs.
            // Safely verify if run_name column exists (in case table was created with custom/minimal schema).
            try {
              const recentRuns = db
                .prepare(
                  'SELECT run_name FROM history_runs WHERE run_name IS NOT NULL ORDER BY started_at DESC LIMIT 100'
                )
                .all() as { run_name: string }[];

              for (const item of recentRuns) {
                if (!item.run_name) continue;
                const match = item.run_name.match(/#(\d+)\b/);
                if (match) {
                  const num = parseInt(match[1], 10);
                  if (!isNaN(num) && num > maxNumberFound) {
                    maxNumberFound = num;
                  }
                }
              }
            } catch {
              /* ignore missing columns if custom schema */
            }

            if (maxNumberFound > 0) {
              return maxNumberFound + 1;
            }
            if (totalCount > 0) {
              return totalCount + 1;
            }
            // Empty database: fall through to the legacy JSONL probe.
          } finally {
            db.close();
          }
        }
      } catch {
        /* fallback to file system / legacy checks */
      }
    }

    // Probe the human-readable history.json export (plain file, no SQLite locking).
    // This is a fallback for the rare case where the SQLite database is locked or
    // otherwise unreadable while the export exists.
    const historyJsonPath = path.resolve(cwd, outputDir, 'history.json');
    if (fs.existsSync(historyJsonPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(historyJsonPath, 'utf8')) as {
          runs?: { run_name?: string }[];
        };
        const maxNumber = (data.runs ?? []).reduce((current, run) => {
          const match = (run.run_name ?? '').match(/#(\d+)\b/);
          return match ? Math.max(current, parseInt(match[1], 10)) : current;
        }, 0);
        if (maxNumber > 0) {
          return maxNumber + 1;
        }
      } catch {
        /* corrupt history.json — continue to legacy probe */
      }
    }

    const legacyCount = countLegacyJsonlRuns(path.resolve(cwd, outputDir, 'runs'));
    if (legacyCount > 0) {
      return legacyCount + 1;
    }
  } catch {
    /* fall through to default */
  }

  return 1;
}

/**
 * Resolves the name and email of the person or CI actor executing the test run.
 * Checks explicit env vars, CI environment variables, git config, and OS user info.
 *
 * @param cwd - Working directory used when querying git config.
 * @returns An object containing `executorName` and `executorEmail` if available.
 */
export function resolveExecutorInfo(cwd: string): {
  executorName?: string;
  executorEmail?: string;
} {
  const runGitConfig = (key: string): string | undefined => {
    try {
      const value = execSync(`git config ${key}`, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      return value || undefined;
    } catch {
      return undefined;
    }
  };

  const envName =
    process.env.ZEN_EXECUTOR_NAME?.trim() ||
    process.env.GITLAB_USER_NAME?.trim() ||
    process.env.GITHUB_ACTOR?.trim() ||
    process.env.BUILD_REQUESTEDFOR?.trim();

  const envEmail =
    process.env.ZEN_EXECUTOR_EMAIL?.trim() ||
    process.env.GITLAB_USER_EMAIL?.trim() ||
    process.env.BUILD_REQUESTEDFOREMAIL?.trim();

  const executorName = envName || runGitConfig('user.name') || os.userInfo().username || undefined;
  const executorEmail = envEmail || runGitConfig('user.email') || undefined;

  return { executorName, executorEmail };
}

/**
 * Computes the real (symlink-resolved) path of a target that may not yet exist,
 * by resolving the nearest existing ancestor and appending the remaining segments.
 *
 * @param target - Absolute target path (may not exist yet).
 * @returns Realpath of the target.
 * @throws If no existing ancestor can be resolved.
 */
function realPathOf(target: string): string {
  if (fs.existsSync(target)) {
    return fs.realpathSync(target);
  }
  const suffix: string[] = [];
  let dir = target;
  while (!fs.existsSync(dir)) {
    suffix.unshift(path.basename(dir));
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`Unable to resolve real path of "${target}"`);
    }
    dir = parent;
  }
  return [fs.realpathSync(dir), ...suffix].join(path.sep);
}

/**
 * Resolves user options and defaults into a complete `ReporterConfig` object.
 *
 * Merges an optional Zen config file (`zen.config.ts`/`.js`, discovered from
 * `configDir`, walking up towards `cwd`, or replaced by an explicit
 * `ZEN_CONFIG_FILE`) with
 * inline options (inline values win field-by-field), then validates every key and
 * falls back to defaults with recorded warnings; fatal configuration errors
 * (e.g. remote history missing a required projectId) are recorded separately.
 * When `configErrors` is populated, `testRunName` (run number `1`) and the
 * `executorName` / `executorEmail` fields are placeholders because callers are
 * expected to abort before running tests.
 *
 * @param inlineConfig - Options passed inline in the runner reporter configuration.
 * @param cwd - Current working directory (defaults to process.cwd()).
 * @param configDir - Directory of the test runner config file; probed for a Zen config file (defaults to no discovery).
 * @returns Fully resolved reporter configuration.
 */
export function resolveConfig(
  inlineConfig?: Record<string, unknown>,
  cwd: string = process.cwd(),
  configDir?: string
): ReporterConfig {
  const configWarnings: string[] = [];
  const configErrors: string[] = [];
  const rawConfig: Record<string, unknown> = {
    ...(configDir ? loadZenConfig(configDir, cwd) : {}),
    ...inlineConfig,
  };

  for (const key of Object.keys(rawConfig)) {
    if (RUNNER_INTERNAL_KEYS.has(key)) {
      continue;
    }
    if (!KNOWN_CONFIG_KEYS.has(key)) {
      const suggestion = findClosestConfigKey(key, KNOWN_CONFIG_KEYS);
      if (suggestion) {
        configWarnings.push(`Unknown configuration key "${key}". Did you mean "${suggestion}"?`);
      } else {
        configWarnings.push(`Unknown configuration key "${key}".`);
      }
    }
  }

  let outputDir = 'zen-report';
  let isCustomOutputDir = false;
  if (rawConfig.outputDir !== undefined) {
    if (typeof rawConfig.outputDir === 'string' && rawConfig.outputDir.trim().length > 0) {
      const raw = rawConfig.outputDir.trim();
      const resolved = path.resolve(cwd, raw);
      const sep = path.sep;
      const inside = isPathContained(resolved, cwd, sep);
      let realContained = inside;

      // Symlink escape check: resolve symlinks and re-verify containment
      if (inside) {
        try {
          const realCwd = fs.realpathSync(cwd);
          const realResolved = realPathOf(resolved);
          if (!isPathContained(realResolved, realCwd, sep)) {
            realContained = false;
          }
        } catch {
          // If realpath fails (e.g. permission), fall back to the basic check
          realContained = inside;
        }
      }
      if (!inside || !realContained) {
        configWarnings.push(
          `Warning: outputDir "${raw}" resolves outside the project root (${cwd}). Falling back to default "zen-report".`
        );
        outputDir = 'zen-report';
      } else {
        // Store as relative-to-cwd for downstream path.resolve(cwd, outputDir) calls
        outputDir = resolved === cwd ? '.' : path.relative(cwd, resolved);
        isCustomOutputDir = true;
        configWarnings.push(`Info: Custom outputDir configured: "${raw}".`);
      }
    } else {
      configWarnings.push(
        `Invalid outputDir "${String(rawConfig.outputDir)}". Falling back to default "zen-report".`
      );
    }
  }

  const packageManager = detectPackageManager(cwd);

  // Only probe the consumer's package.json/directory when no explicit projectName
  // was supplied, avoiding an unnecessary disk read on the explicit-name path.
  const derivedProjectName =
    rawConfig.projectName === undefined ? deriveProjectName(cwd) : undefined;
  let projectName = derivedProjectName ?? 'Test Automation Project';
  if (rawConfig.projectName !== undefined) {
    if (typeof rawConfig.projectName === 'string' && rawConfig.projectName.trim().length > 0) {
      projectName = rawConfig.projectName.trim();
    } else {
      projectName = 'Test Automation Project';
      configWarnings.push(
        `Invalid projectName "${String(rawConfig.projectName)}". Falling back to default "Test Automation Project".`
      );
    }
  } else if (derivedProjectName !== undefined) {
    configWarnings.push(
      `Info: Derived project name "${derivedProjectName}" from the consumer project (set projectName to override).`
    );
  }

  let rawTestRunName: string | undefined = undefined;
  let testRunNamePattern = 'Test Run #{N}';
  if (rawConfig.testRunName !== undefined) {
    if (typeof rawConfig.testRunName === 'string' && rawConfig.testRunName.trim().length > 0) {
      rawTestRunName = rawConfig.testRunName;
      testRunNamePattern = rawConfig.testRunName;
    } else {
      configWarnings.push(
        `Invalid testRunName "${String(rawConfig.testRunName)}". Falling back to default "Test Run #{N}".`
      );
    }
  }

  let singleSummaryFile = false;
  if (rawConfig.singleSummaryFile !== undefined) {
    if (typeof rawConfig.singleSummaryFile === 'boolean') {
      singleSummaryFile = rawConfig.singleSummaryFile;
    } else {
      configWarnings.push(
        `Invalid singleSummaryFile "${String(rawConfig.singleSummaryFile)}" (expected boolean). Falling back to false.`
      );
    }
  }

  let testEnvironment: string | undefined;
  if (rawConfig.testEnvironment !== undefined) {
    if (
      typeof rawConfig.testEnvironment === 'string' &&
      rawConfig.testEnvironment.trim().length > 0
    ) {
      testEnvironment = rawConfig.testEnvironment.trim();
    } else {
      configWarnings.push(
        `Invalid testEnvironment "${String(rawConfig.testEnvironment)}" (expected non-empty string). Falling back to default.`
      );
    }
  }
  const envTestEnvironment = process.env.ZEN_REPORT_ENV?.trim();
  const resolvedTestEnvironment = envTestEnvironment || testEnvironment || DEFAULT_TEST_ENVIRONMENT;
  let minimalReport = false;
  if (rawConfig.minimalReport !== undefined) {
    if (typeof rawConfig.minimalReport === 'boolean') {
      minimalReport = rawConfig.minimalReport;
    } else {
      configWarnings.push(
        `Invalid minimalReport "${String(rawConfig.minimalReport)}" (expected boolean). Falling back to false.`
      );
    }
  }

  let theme = 'Bamboo';
  if (rawConfig.theme != null) {
    const rawThemeStr = String(rawConfig.theme);
    const normalized = normalizeTheme(rawThemeStr);
    if (normalized) {
      theme = normalized;
    } else {
      configWarnings.push(
        `Unknown theme "${rawThemeStr}". Falling back to default "Bamboo" theme.`
      );
    }
  }

  let darkMode: 'system' | 'light' | 'dark' = 'system';
  if (rawConfig.darkMode !== undefined) {
    const rawDark = rawConfig.darkMode;
    if (
      rawDark === true ||
      rawDark === false ||
      rawDark === 'system' ||
      rawDark === 'light' ||
      rawDark === 'dark'
    ) {
      darkMode = parseDarkMode(rawDark);
    } else {
      configWarnings.push(
        `Unknown darkMode "${String(rawDark)}". Falling back to default "system".`
      );
      darkMode = 'system';
    }
  }

  let enableHistory: 'auto' | boolean = 'auto';
  let history: HistoryConfig | undefined = undefined;

  // Shared advisory for local history without an explicit project id: a deterministic
  // id is derived from the project name, but setting an explicit id prevents history
  // from splitting if the repository or package is renamed.
  const projectIdAdvisory =
    'Info: No explicit project id is configured (set "history.projectId" or the ZEN_PROJECT_ID environment variable). A deterministic project id will be derived from the project name; setting an explicit project id is recommended so renaming the repository or package does not split history.';
  if (rawConfig.history !== undefined) {
    const rawHistory = rawConfig.history;
    if (rawHistory === false) {
      history = false;
      enableHistory = false;
    } else if (rawHistory === true) {
      history = true;
      enableHistory = true;
      if (!process.env.ZEN_PROJECT_ID?.trim()) {
        configWarnings.push(projectIdAdvisory);
      }
    } else if (
      typeof rawHistory === 'object' &&
      rawHistory !== null &&
      !Array.isArray(rawHistory)
    ) {
      const histObj = rawHistory as Record<string, unknown>;
      const mode = histObj.mode;
      if (mode === 'off') {
        history = rawHistory as HistoryConfig;
        enableHistory = false;
      } else if (mode === 'local' || mode === undefined) {
        history = rawHistory as HistoryConfig;
        enableHistory = true;
        const hasProjectId =
          (typeof histObj.projectId === 'string' && histObj.projectId.trim().length > 0) ||
          Boolean(process.env.ZEN_PROJECT_ID?.trim());
        if (!hasProjectId) {
          configWarnings.push(projectIdAdvisory);
        }
      } else if (mode === 'remote') {
        const hasServerUrl =
          (typeof histObj.serverUrl === 'string' && histObj.serverUrl.trim().length > 0) ||
          Boolean(process.env.ZEN_SERVER_URL?.trim());
        if (hasServerUrl) {
          history = rawHistory as HistoryConfig;
          enableHistory = true;
          if (
            !(typeof histObj.apiKey === 'string' && histObj.apiKey.trim().length > 0) &&
            !process.env.ZEN_SERVER_API_KEY?.trim()
          ) {
            configErrors.push(
              'Remote history mode requires an API key: set "history.apiKey" in your config or the ZEN_SERVER_API_KEY environment variable; ingestion requests are rejected by the server without one.'
            );
          }
          const hasRemoteProjectId =
            (typeof histObj.projectId === 'string' && histObj.projectId.trim().length > 0) ||
            Boolean(process.env.ZEN_PROJECT_ID?.trim());
          if (!hasRemoteProjectId) {
            configErrors.push(
              'Remote history mode requires an explicit project id: set "history.projectId" in your config or the ZEN_PROJECT_ID environment variable. Remote ingestion cannot derive a project id from the project name, so ingestion would fail once the run completes.'
            );
          }
        } else {
          configWarnings.push(
            'Invalid history configuration for remote mode (missing or empty "serverUrl" or ZEN_SERVER_URL). Falling back to local history.'
          );
          history = undefined;
          enableHistory = true;
        }
      } else {
        configWarnings.push(
          `Unknown history mode "${String(mode)}". Falling back to default local history.`
        );
        history = undefined;
        enableHistory = true;
      }
    } else {
      configWarnings.push(
        `Invalid history configuration "${String(rawHistory)}". Falling back to default local history.`
      );
      history = undefined;
      enableHistory = true;
    }
  }

  if (minimalReport) {
    enableHistory = false;
  } else if (rawConfig.enableHistory !== undefined && history === undefined) {
    if (typeof rawConfig.enableHistory === 'boolean') {
      enableHistory = rawConfig.enableHistory;
    } else if (rawConfig.enableHistory === 'auto') {
      enableHistory = 'auto';
    } else {
      configWarnings.push(
        `Unknown enableHistory "${String(rawConfig.enableHistory)}". Falling back to default "auto".`
      );
    }
  }

  let consoleProgress: 'auto' | 'line' | 'dot' | boolean = 'auto';

  if (rawConfig.consoleProgress !== undefined) {
    if (typeof rawConfig.consoleProgress === 'boolean') {
      consoleProgress = rawConfig.consoleProgress;
    } else if (
      rawConfig.consoleProgress === 'auto' ||
      rawConfig.consoleProgress === 'line' ||
      rawConfig.consoleProgress === 'dot'
    ) {
      consoleProgress = rawConfig.consoleProgress;
    } else {
      configWarnings.push(
        `Unknown consoleProgress "${String(rawConfig.consoleProgress)}". Falling back to default "auto".`
      );
    }
  }

  let openAutomatically: 'always' | 'never' | 'on-failure-only' = 'never';

  if (rawConfig.openAutomatically !== undefined) {
    if (
      rawConfig.openAutomatically === 'always' ||
      rawConfig.openAutomatically === 'never' ||
      rawConfig.openAutomatically === 'on-failure-only'
    ) {
      openAutomatically = rawConfig.openAutomatically;
    } else {
      configWarnings.push(
        `Unknown openAutomatically "${String(rawConfig.openAutomatically)}". Falling back to default "never".`
      );
    }
  }

  // Must stay after every configErrors.push(...) call.
  const hasFatalErrors = configErrors.length > 0 && enableHistory !== false;

  // Skip run-number and git-executor probes when fatal config errors will abort the run.
  const runNumber = hasFatalErrors ? 1 : resolveRunNumber(cwd, outputDir, history);

  const testRunName = testRunNamePattern.replaceAll('{N}', String(runNumber));

  let systemNotices: string[] | undefined = undefined;
  if (Array.isArray(rawConfig.systemNotices)) {
    systemNotices = rawConfig.systemNotices.filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0
    );
  }

  const { executorName, executorEmail } = hasFatalErrors
    ? { executorName: undefined, executorEmail: undefined }
    : resolveExecutorInfo(cwd);

  return {
    outputDir,
    isCustomOutputDir,
    packageManager,
    projectName,
    testRunName,
    testEnvironment: resolvedTestEnvironment,
    rawTestRunName,
    executorName,
    executorEmail,
    singleSummaryFile,
    theme,
    isCustomTheme: rawConfig.theme != null && theme !== 'Bamboo',
    darkMode,
    isCustomDarkMode: rawConfig.darkMode != null && darkMode !== 'system',
    enableHistory,
    history,
    minimalReport,
    consoleProgress,
    openAutomatically,
    configWarnings: configWarnings.length > 0 ? configWarnings : undefined,
    // Remote-history config errors are only fatal when history ingestion will
    // run; a disabled enableHistory (e.g. minimalReport) makes them moot.
    configErrors: hasFatalErrors ? configErrors : undefined,
    systemNotices: systemNotices && systemNotices.length > 0 ? systemNotices : undefined,
    errorLog: resolveErrorLogEnabled(
      typeof rawConfig.errorLog === 'boolean' ? rawConfig.errorLog : undefined
    ),
  };
}
