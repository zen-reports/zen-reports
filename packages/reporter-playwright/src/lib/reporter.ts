import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execSync } from 'child_process';
import { createRequire } from 'module';
import {
  getGitBranch,
  getGitCommit,
  getOsName,
  getPlaywrightVersion,
  resolveHistoryDbPath,
  writeRunHistory,
} from '@zen-reports/zen-cli';
import { processAttachments } from './attachmentManager';
import {
  convertPlaywrightSteps,
  normalizeTheme,
  parseDarkMode,
  sanitizeAnsi,
  setFsModule,
} from '@zen-reports/zen-core';
import { generateTerminalSummaryTable } from '@zen-reports/zen-core';
import { detectPackageManager } from './dataProcessor';
import { generateHtmlReport } from './htmlReportGenerator';
import { ProgressPrinter, type ProgressMode, type TestStatus } from './progressPrinter';
import { buildSuitesFromCases } from '@zen-reports/zen-core';
import { countStepCategories } from '@zen-reports/zen-core';
import type {
  DisabledHistoryConfig,
  HistoryConfig,
  LocalHistoryConfig,
  RemoteHistoryConfig,
} from '@zen-reports/zen-core';
import type {
  ReportData,
  ResultSummary,
  TestCase as TestCaseModel,
  TestError,
  TestRun as TestRunModel,
  TestSuite,
} from '@zen-reports/zen-core';

setFsModule(fs);

/**
 * Traverses parent suites to build a describe path array for a test case.
 *
 * @param test - Playwright TestCase object.
 * @returns Array of describe suite titles leading up to the test case.
 */
function getDescribePath(test: TestCase): string[] {
  const describePath: string[] = [];
  let curr: Suite | undefined = test.parent;

  while (curr) {
    if (curr.type === 'file' || curr.type === 'project' || curr.type === 'root') {
      break;
    }
    if (curr.type === 'describe' && curr.title) {
      describePath.unshift(curr.title);
    }
    curr = curr.parent;
  }

  return describePath;
}

/**
 * Loads the optional `zen.config.json` file from the given directory, if present.
 *
 * @param configDir - Directory containing the Playwright configuration file.
 * @returns The parsed options object, or `null` when no `zen.config.json` exists.
 * @throws {Error} When `zen.config.json` exists but contains invalid JSON or is not a plain object.
 */
function loadZenConfigFile(configDir: string): Record<string, unknown> | null {
  const filePath = path.join(configDir, 'zen.config.json');

  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw new Error(
      `Zen Reporter: failed to read ${filePath}. Fix or remove the file; its options are not used silently. ` +
        `Cause: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Zen Reporter: failed to parse ${filePath} as JSON. Fix or remove the file; its options are not used silently. ` +
        `Cause: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(
      `Zen Reporter: ${filePath} must contain a plain object of reporter options (e.g. { "projectName": "My Project" }).`
    );
  }

  return parsed as Record<string, unknown>;
}

export interface ReporterConfig {
  outputDir: string;
  isCustomOutputDir?: boolean;
  packageManager: string;
  projectName: string;
  testRunName: string;
  rawTestRunName?: string;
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
  systemNotices?: string[];
}

/**
 * Recognized configuration keys accepted by `resolveConfig`.
 */
const KNOWN_CONFIG_KEYS = new Set([
  'outputDir',
  'projectName',
  'testRunName',
  'singleSummaryFile',
  'minimalReport',
  'theme',
  'darkMode',
  'enableHistory',
  'history',
  'consoleProgress',
  'openAutomatically',
  'systemNotices',
]);

/**
 * Playwright internal or runner-injected keys passed to reporter constructors
 * that should be ignored during unrecognized key validation.
 */
const PLAYWRIGHT_INTERNAL_KEYS = new Set(['configDir', '_mode', '_commandHash']);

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
 * Resolves user options and defaults into a complete `ReporterConfig` object.
 *
 * @param inlineConfig - Options passed inline in the Playwright reporter tuple.
 * @param cwd - Current working directory (defaults to process.cwd()).
 * @param configDir - Directory of the Playwright config file; probed for `zen.config.json` (defaults to no discovery).
 * @returns Fully resolved reporter configuration.
 */
export function resolveConfig(
  inlineConfig?: Record<string, unknown>,
  cwd: string = process.cwd(),
  configDir?: string
): ReporterConfig {
  const rawConfig: Record<string, unknown> = {
    ...(configDir ? loadZenConfigFile(configDir) : {}),
    ...inlineConfig,
  };

  const configWarnings: string[] = [];

  for (const key of Object.keys(rawConfig)) {
    if (PLAYWRIGHT_INTERNAL_KEYS.has(key)) {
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
  if (rawConfig?.outputDir !== undefined) {
    if (typeof rawConfig.outputDir === 'string' && rawConfig.outputDir.trim().length > 0) {
      outputDir = rawConfig.outputDir.trim();
      isCustomOutputDir = true;
      configWarnings.push(`Info: Custom outputDir configured: "${outputDir}".`);
    } else {
      configWarnings.push(
        `Invalid outputDir "${String(rawConfig.outputDir)}". Falling back to default "zen-report".`
      );
    }
  }

  const packageManager = detectPackageManager(cwd);

  let projectName = 'Test Automation Project';
  if (rawConfig?.projectName !== undefined) {
    if (typeof rawConfig.projectName === 'string' && rawConfig.projectName.trim().length > 0) {
      projectName = rawConfig.projectName.trim();
    } else {
      configWarnings.push(
        `Invalid projectName "${String(rawConfig.projectName)}". Falling back to default "Test Automation Project".`
      );
    }
  }

  let rawTestRunName: string | undefined = undefined;
  let testRunNamePattern = 'Test Run #{N}';
  if (rawConfig?.testRunName !== undefined) {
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
  if (rawConfig?.singleSummaryFile !== undefined) {
    if (typeof rawConfig.singleSummaryFile === 'boolean') {
      singleSummaryFile = rawConfig.singleSummaryFile;
    } else {
      configWarnings.push(
        `Invalid singleSummaryFile "${String(rawConfig.singleSummaryFile)}" (expected boolean). Falling back to false.`
      );
    }
  }

  let minimalReport = false;
  if (rawConfig?.minimalReport !== undefined) {
    if (typeof rawConfig.minimalReport === 'boolean') {
      minimalReport = rawConfig.minimalReport;
    } else {
      configWarnings.push(
        `Invalid minimalReport "${String(rawConfig.minimalReport)}" (expected boolean). Falling back to false.`
      );
    }
  }

  let theme = 'Bamboo';
  if (rawConfig?.theme != null) {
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
  if (rawConfig?.darkMode !== undefined) {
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

  if (rawConfig?.history !== undefined) {
    const rawHistory = rawConfig.history;
    if (rawHistory === false) {
      history = false;
      enableHistory = false;
    } else if (rawHistory === true) {
      history = true;
      enableHistory = true;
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
      } else if (mode === 'remote') {
        if (typeof histObj.serverUrl === 'string' && histObj.serverUrl.trim().length > 0) {
          history = rawHistory as HistoryConfig;
          enableHistory = true;
        } else {
          configWarnings.push(
            'Invalid history configuration for remote mode (missing or empty "serverUrl"). Falling back to local history.'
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
  } else if (rawConfig?.enableHistory !== undefined && history === undefined) {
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

  if (rawConfig?.consoleProgress !== undefined) {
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

  if (rawConfig?.openAutomatically !== undefined) {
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

  let runNumber = 1;

  try {
    const dbPath = resolveHistoryDbPath(cwd, path.resolve(cwd, outputDir), history);

    let countedFromDb = false;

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
              runNumber = maxNumberFound + 1;
              countedFromDb = true;
            } else if (totalCount > 0) {
              runNumber = totalCount + 1;
              countedFromDb = true;
            }
          } finally {
            db.close();
          }
        }
      } catch {
        /* fallback to file system / legacy checks */
      }
    }

    if (!countedFromDb) {
      const runsDir = path.resolve(cwd, outputDir, 'runs');
      if (fs.existsSync(runsDir)) {
        const files = fs.readdirSync(runsDir);
        const runFiles = files.filter((f) => f.endsWith('.jsonl'));
        runNumber = runFiles.length + 1;
      }
    }
  } catch {
    runNumber = 1;
  }

  /**
   * Resolves the name and email of the person or CI actor executing the test run.
   * Checks explicit env vars, CI environment variables, git config, and OS user info.
   *
   * @param cwd - Working directory used when querying git config.
   * @returns An object containing `executorName` and `executorEmail` if available.
   */
  function resolveExecutorInfo(cwd: string): { executorName?: string; executorEmail?: string } {
    const runGitConfig = (key: string): string | undefined => {
      try {
        const value = execSync(`git config ${key}`, {
          cwd,
          encoding: 'utf-8',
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

    const executorName =
      envName || runGitConfig('user.name') || os.userInfo().username || undefined;
    const executorEmail = envEmail || runGitConfig('user.email') || undefined;

    return { executorName, executorEmail };
  }

  const testRunName = testRunNamePattern.replaceAll('{N}', String(runNumber));

  let systemNotices: string[] | undefined = undefined;
  if (Array.isArray(rawConfig?.systemNotices)) {
    systemNotices = rawConfig.systemNotices.filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0
    );
  }

  const { executorName, executorEmail } = resolveExecutorInfo(cwd);

  return {
    outputDir,
    isCustomOutputDir,
    packageManager,
    projectName,
    testRunName,
    rawTestRunName,
    executorName,
    executorEmail,
    singleSummaryFile,
    theme,
    isCustomTheme: rawConfig?.theme != null && theme !== 'Bamboo',
    darkMode,
    isCustomDarkMode: rawConfig?.darkMode != null && darkMode !== 'system',
    enableHistory,
    history,
    minimalReport,
    consoleProgress,
    openAutomatically,
    configWarnings: configWarnings.length > 0 ? configWarnings : undefined,
    systemNotices: systemNotices && systemNotices.length > 0 ? systemNotices : undefined,
  };
}

/**
 * Custom Playwright Test reporter generating interactive HTML and structured JSON reports.
 */
class ZenReporter implements Reporter {
  private config!: FullConfig;
  private reportConfig!: ReporterConfig;
  private testCaseMap = new Map<string, TestCaseModel>();
  private startTime = '';
  private testCases: TestCaseModel[] = [];
  private options?: Record<string, unknown>;
  private progressPrinter = new ProgressPrinter();

  /**
   * Constructs a new ZenReporter instance.
   *
   * @param options - Optional reporter options override.
   */
  constructor(options?: Record<string, unknown>) {
    this.options = options;
  }

  /** Resets internal run state before commencing a test run. */
  private resetRunState(): void {
    this.testCaseMap.clear();
    this.testCases = [];
    this.progressPrinter.reset();
  }

  /**
   * Groups flat test case models into hierarchical test suite structures.
   *
   * @returns List of processed test suites.
   */
  private buildSuites(): TestSuite[] {
    return buildSuitesFromCases(this.testCases);
  }

  /**
   * Initializes a internal `TestCaseModel` from Playwright's `TestCase` object.
   *
   * @param test - Playwright TestCase object.
   * @param initialStatus - Initial status to assign.
   * @returns Structured TestCaseModel instance.
   */
  private createTestCaseModel(
    test: TestCase,
    initialStatus: TestCaseModel['status']
  ): TestCaseModel {
    const fileName = test.location?.file
      ? test.location.file.replace(process.cwd(), '')
      : test.parent.location?.file
        ? test.parent.location.file.replace(process.cwd(), '')
        : 'unknown file';

    const testCase: TestCaseModel = {
      title: test.title,
      parent: test.parent.title,
      project: test.parent.project()?.name || 'unknown',
      fileName,
      status: initialStatus,
      duration: 0,
      steps: [],
      stdout: [],
      stderr: [],
      annotations: test.annotations
        ? test.annotations.map((a) => ({
            type: a.type,
            description: a.description || null,
            location: a.location
              ? {
                  file: a.location.file,
                  line: a.location.line,
                  column: a.location.column,
                }
              : null,
          }))
        : [],
      attachments: [],
      tags: test.tags.flatMap((tag) => tag.replace('@', '')),
      describePath: getDescribePath(test),
      attempts: 0,
      failedAttempts: [],
    };

    testCase.tags?.push(testCase.project);

    return testCase;
  }

  /**
   * Maps Playwright test result errors to internal `TestError` models.
   *
   * @param resultError - Playwright test error object.
   * @returns Array of TestError objects or undefined.
   */
  private mapTestError(resultError: TestResult['error']): TestError[] | undefined {
    if (!resultError) return undefined;

    return [
      {
        name: 'Error',
        message: sanitizeAnsi(resultError.message || ''),
        stack: sanitizeAnsi(resultError.stack || ''),
        location: resultError.location
          ? {
              file: resultError.location.file,
              line: resultError.location.line,
              column: resultError.location.column,
            }
          : null,
        snippet: resultError.snippet || '',
        cause: (resultError.cause as unknown as TestError) || null,
      },
    ];
  }

  /**
   * Normalizes stdout/stderr chunks into discrete lines.
   * Strips an optional trailing newline so standard log statements don't produce an extra empty line.
   *
   * @param entries - Array of string or Buffer output chunks from Playwright test result.
   * @returns Array of discrete line strings, or undefined if empty.
   */
  private processOutputEntries(entries: (string | Buffer)[] | undefined): string[] | undefined {
    if (!entries || entries.length === 0) return undefined;

    const fullText = entries
      .map((entry) => (typeof entry === 'string' ? entry : entry.toString('utf8')))
      .join('');

    if (!fullText) return undefined;

    const lines = fullText.split(/\r?\n/);
    if (lines.length > 0 && lines[lines.length - 1] === '') {
      lines.pop();
    }

    return lines.length > 0 ? lines : undefined;
  }

  /**
   * Computes high-level result summary statistics for the completed test run.
   *
   * @param endTime - ISO timestamp of completion.
   * @param wallClockDuration - Total wall clock duration in milliseconds.
   * @returns ResultSummary metrics object.
   */
  private computeResultSummary(endTime: string, wallClockDuration: number): ResultSummary {
    let flaky = 0;
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    let timedOut = 0;
    let interrupted = 0;
    let totalSequentialDuration = 0;

    for (const tc of this.testCases) {
      totalSequentialDuration += tc.duration || 0;
      switch (tc.status) {
        case 'passed':
          if ((tc.failedAttempts?.length ?? 0) > 0) {
            flaky++;
          } else {
            passed++;
          }
          break;
        case 'failed':
          failed++;
          break;
        case 'skipped':
          skipped++;
          break;
        case 'timedOut':
          timedOut++;
          break;
        case 'interrupted':
          interrupted++;
          break;
      }
    }
    const numberOfProjects = this.config.projects.length;

    const gitCommitInfo = getGitCommit();

    return {
      total: this.testCases.length,
      passed,
      flaky,
      failed,
      skipped,
      timedOut,
      interrupted,
      startTime: this.startTime,
      endTime,
      duration: wallClockDuration,
      totalSequentialDuration,
      numberOfProjects,
      workers: this.config?.workers,
      playwrightVersion: getPlaywrightVersion(),
      osName: getOsName(),
      gitBranch: getGitBranch(),
      gitCommit: gitCommitInfo.short,
      gitCommitFull: gitCommitInfo.full,
    };
  }

  /**
   * Playwright lifecycle hook called before running tests.
   *
   * @param config - Full Playwright test configuration.
   * @param suite - Root test suite object.
   */
  onBegin(config: FullConfig, suite: Suite): void {
    this.config = config;
    const rawReporterConfig = (config as FullConfig & { reporterConfig?: unknown }).reporterConfig;
    const configOptions =
      this.options ||
      (typeof rawReporterConfig === 'object' && rawReporterConfig !== null
        ? (rawReporterConfig as Record<string, unknown>)
        : undefined);

    this.reportConfig = resolveConfig(
      configOptions,
      process.cwd(),
      config.configFile ? path.dirname(config.configFile) : process.cwd()
    );

    if (this.reportConfig.configWarnings?.length) {
      const isTTY =
        typeof process !== 'undefined' && process.stderr && Boolean(process.stderr.isTTY);
      for (const warning of this.reportConfig.configWarnings) {
        if (isTTY) {
          console.warn(`\x1b[33m[Zen Reporter Warning]\x1b[0m ${warning}`);
        } else {
          console.warn(`[Zen Reporter Warning] ${warning}`);
        }
      }
    }

    if (this.reportConfig.enableHistory === true) {
      try {
        require.resolve('@duckdb/node-api');
      } catch {
        throw new Error(
          'Zen Reporter: history is explicitly enabled (enableHistory: true), but "@duckdb/node-api" is not installed. Please install "@duckdb/node-api" or set enableHistory to "auto" or false.'
        );
      }
    }

    this.startTime = new Date().toISOString();

    const allTests = suite.allTests();
    this.resetRunState();

    let progressMode: ProgressMode;
    const cp = this.reportConfig.consoleProgress;

    if (cp === false) {
      progressMode = 'none';
    } else if (cp === 'line') {
      progressMode = 'line';
    } else if (cp === 'dot') {
      progressMode = 'dot';
    } else {
      const isTTY =
        typeof process !== 'undefined' && process.stdout && Boolean(process.stdout.isTTY);
      progressMode = isTTY ? 'line' : 'dot';
    }

    this.progressPrinter.init(allTests.length, progressMode);

    if (progressMode === 'dot') {
      const workers = this.config.workers || 1;
      const workerStr = workers === 1 ? '1 worker (serially)' : `${workers} workers (in parallel)`;
      console.log(
        `Running total ${allTests.length} tests, ${workerStr}\n\nLegend: . passed | F failed | T timed out | I interrupted | ± flaky | s skipped\n`
      );
    }

    for (const test of allTests) {
      const testCase = this.createTestCaseModel(test, 'skipped');
      this.testCaseMap.set(test.id, testCase);
    }
  }

  /**
   * Playwright lifecycle hook called when a test case begins execution.
   *
   * @param test - Playwright TestCase object.
   * @param _result - Playwright TestResult object.
   */
  onTestBegin(test: TestCase, _result: TestResult): void {
    this.progressPrinter.onWorkerStart(test.id);

    let existing = this.testCaseMap.get(test.id);
    if (!existing) {
      existing = this.createTestCaseModel(test, 'passed');
      this.testCaseMap.set(test.id, existing);
    }

    existing.attempts = (existing.attempts ?? 0) + 1;
  }

  /**
   * Playwright lifecycle hook called when a test case finishes execution.
   *
   * @param test - Playwright TestCase object.
   * @param result - Playwright TestResult object.
   */
  onTestEnd(test: TestCase, result: TestResult): void {
    const testCase = this.testCaseMap.get(test.id);
    if (!testCase) return;

    testCase.status =
      result.status === 'passed'
        ? 'passed'
        : result.status === 'failed'
          ? 'failed'
          : result.status === 'skipped'
            ? 'skipped'
            : result.status === 'timedOut'
              ? 'timedOut'
              : result.status === 'interrupted'
                ? 'interrupted'
                : 'failed';

    const attemptSteps =
      result.steps && result.steps.length > 0
        ? convertPlaywrightSteps(result.steps, fs)
        : undefined;
    const stepDurationSum = attemptSteps
      ? attemptSteps.reduce((sum, step) => sum + (step.duration || 0), 0)
      : 0;
    const attemptDuration =
      typeof result.duration === 'number' && result.duration > 0
        ? result.duration
        : stepDurationSum;

    testCase.duration = attemptDuration;

    if (test.annotations) {
      testCase.annotations = test.annotations.map((a) => ({
        type: a.type,
        description: a.description || null,
        location: a.location
          ? {
              file: a.location.file,
              line: a.location.line,
              column: a.location.column,
            }
          : null,
      }));
    }

    const attemptStdout = this.processOutputEntries(result.stdout);
    const attemptStderr = this.processOutputEntries(result.stderr);

    const attemptAttachments = processAttachments(
      test.id,
      result.attachments,
      this.reportConfig.outputDir
    );
    testCase.attachments = attemptAttachments;
    testCase.errors = this.mapTestError(result.error);

    if (
      result.status === 'failed' ||
      result.status === 'timedOut' ||
      result.status === 'interrupted'
    ) {
      testCase.failedAttempts = testCase.failedAttempts ?? [];
      testCase.failedAttempts.push({
        status: result.status,
        duration: attemptDuration,
        error: testCase.errors && testCase.errors.length > 0 ? testCase.errors[0] : null,
        steps: attemptSteps,
        stdout: attemptStdout,
        stderr: attemptStderr,
        attachments: attemptAttachments,
      });
    }

    testCase.steps = attemptSteps;
    testCase.stdout = attemptStdout;
    testCase.stderr = attemptStderr;

    const status = testCase.status;
    const projStr =
      testCase.project && testCase.project !== 'unknown' ? `[${testCase.project}] ` : '';
    const shortName = `${projStr}${testCase.fileName} › ${testCase.title}`;

    if (status === 'failed' || status === 'timedOut' || status === 'interrupted') {
      this.progressPrinter.clearLineProgress();
      const durationStr = testCase.duration > 0 ? ` (${testCase.duration}ms)` : '';
      const isRetrying = (result.retry ?? 0) < (test.retries ?? 0);
      if (isRetrying) {
        console.log(
          `🔁 [RETRYING] ${shortName}${durationStr} (attempt ${result.retry + 1}/${test.retries + 1})`
        );
      } else if (status === 'timedOut') {
        console.log(`⏱️ [TIMED OUT] ${shortName}${durationStr}`);
      } else if (status === 'interrupted') {
        console.log(`⚡ [INTERRUPTED] ${shortName}${durationStr}`);
      } else {
        console.log(`❌ [FAILED] ${shortName}${durationStr}`);
      }
    } else if (status === 'passed' && (result.retry ?? 0) > 0) {
      this.progressPrinter.clearLineProgress();
      const durationStr = testCase.duration > 0 ? ` (${testCase.duration}ms)` : '';
      console.log(
        `🔄 [FLAKY] ${shortName}${durationStr} (passed on attempt ${result.retry + 1}/${(test.retries ?? 0) + 1})`
      );
    }

    let dotStatus: TestStatus = status;

    if (status === 'passed' && (testCase.failedAttempts?.length ?? 0) > 0) {
      dotStatus = 'flaky';
    }

    this.progressPrinter.onTestComplete(test.id, dotStatus, shortName);
  }

  /**
   * Playwright lifecycle hook called after all tests complete.
   *
   * @param result - Full test execution result details.
   */
  async onEnd(result: FullResult): Promise<void> {
    this.progressPrinter.clearLineProgress();
    console.log(
      '\n\x1b[33m⚡\x1b[0m Zen Reporter: Processing test results and generating report...'
    );

    if (result.status === 'interrupted') {
      for (const testCase of this.testCaseMap.values()) {
        if ((testCase.attempts ?? 0) === 0) {
          testCase.status = 'interrupted';
        }
      }
    }

    this.testCases = Array.from(this.testCaseMap.values());

    if (!this.startTime) {
      this.startTime = new Date().toISOString();
    }
    const endTime = new Date().toISOString();
    const startTimeMs = new Date(this.startTime).getTime();
    const endTimeMs = new Date(endTime).getTime();
    const wallClockDuration = Math.max(0, endTimeMs - startTimeMs);
    const summary = this.computeResultSummary(endTime, wallClockDuration);
    const suites = this.buildSuites();
    const stepCategories = countStepCategories(suites);

    if (this.reportConfig.enableHistory !== false) {
      const historyOptions =
        typeof this.reportConfig.history === 'object' &&
        this.reportConfig.history !== null &&
        this.reportConfig.history.mode === 'local'
          ? this.reportConfig.history
          : undefined;

      const updatedSystemNotices = await writeRunHistory({
        startTime: this.startTime,
        testRunName: this.reportConfig.testRunName,
        rawTestRunName: this.reportConfig.rawTestRunName,
        executorName: this.reportConfig.executorName,
        executorEmail: this.reportConfig.executorEmail,
        projectName: this.reportConfig.projectName,
        shard: this.config?.shard,
        outputDir: this.reportConfig.outputDir,
        summary,
        endedAt: endTime,
        testCases: this.testCases,
        stepCategories,
        historyConfig: this.reportConfig.history,
        maxRuns: historyOptions?.maxRuns,
        windowSize: historyOptions?.windowSize,
        configWarnings: this.reportConfig.configWarnings,
        systemNotices: this.reportConfig.systemNotices,
        onResolvedTestRunName: (resolvedName) => {
          this.reportConfig.testRunName = resolvedName;
        },
      });

      if (updatedSystemNotices) {
        this.reportConfig.systemNotices = updatedSystemNotices;
      }
    }

    try {
      const resolvedOutDir = path.resolve(process.cwd(), this.reportConfig.outputDir);
      fs.mkdirSync(resolvedOutDir, { recursive: true });
      const historyMeta =
        typeof this.reportConfig.history === 'object' && this.reportConfig.history !== null
          ? {
              mode: this.reportConfig.history.mode,
              ...(this.reportConfig.history.mode === 'remote'
                ? {
                    serverUrl: this.reportConfig.history.serverUrl,
                    projectId: this.reportConfig.history.projectId,
                  }
                : {}),
            }
          : { mode: this.reportConfig.history ?? 'local' };
      fs.writeFileSync(
        path.join(resolvedOutDir, '.zen-config.json'),
        JSON.stringify({ outputDir: this.reportConfig.outputDir, history: historyMeta }, null, 2)
      );
    } catch {
      /* ignore non-critical .zen-config.json write errors */
    }

    const testRun: TestRunModel = {
      summary,
      suites,
      projectName: this.reportConfig.projectName,
      testRunName: this.reportConfig.testRunName,
      rawTestRunName: this.reportConfig.rawTestRunName,
      executorName: this.reportConfig.executorName,
      executorEmail: this.reportConfig.executorEmail,
      theme: this.reportConfig.theme,
      isCustomTheme: this.reportConfig.isCustomTheme,
      darkMode: this.reportConfig.darkMode,
      isCustomDarkMode: this.reportConfig.isCustomDarkMode,
      enableHistory: this.reportConfig.enableHistory,
      history: this.reportConfig.history,
      minimalReport: this.reportConfig.minimalReport,
      outputDir: this.reportConfig.outputDir,
      isCustomOutputDir: this.reportConfig.isCustomOutputDir,
      singleSummaryFile: this.reportConfig.singleSummaryFile,
      openAutomatically: this.reportConfig.openAutomatically,
      configWarnings: this.reportConfig.configWarnings,
      systemNotices: this.reportConfig.systemNotices,
    };

    const reportData: ReportData = { testRun };

    const cwd = process.cwd();
    const normalizedCwd = cwd.endsWith('/') ? cwd.slice(0, -1) : cwd;
    const outputDir = path.resolve(normalizedCwd, this.reportConfig.outputDir);
    fs.mkdirSync(outputDir, { recursive: true });

    const jsonPath = path.join(outputDir, 'report.json');
    fs.writeFileSync(jsonPath, JSON.stringify(reportData, null, 2), 'utf8');

    const summaryTable = generateTerminalSummaryTable(
      summary,
      this.reportConfig.projectName,
      this.reportConfig.testRunName,
      this.reportConfig.executorName || this.reportConfig.executorEmail
    );
    console.log('\n' + summaryTable);

    generateHtmlReport(outputDir, reportData, summary, {
      outputDir: this.reportConfig.outputDir,
      packageManager: this.reportConfig.packageManager,
      enableHistory: this.reportConfig.enableHistory,
      singleSummaryFile: this.reportConfig.singleSummaryFile,
      openAutomatically: this.reportConfig.openAutomatically,
    });
  }
}

export { getShowReportCommand, updateReportHtmlFiles } from './htmlReportGenerator';
export { SqliteHistoryStore, RemoteHistoryStore, migrateJsonlToSqlite } from '@zen-reports/zen-cli';
export type {
  CleanHistoryOptions,
  CleanHistoryResult,
  ConflictingRunDetail,
  MigrationOptions,
  MigrationResult,
} from '@zen-reports/zen-cli';
export type { DisabledHistoryConfig, HistoryConfig, LocalHistoryConfig, RemoteHistoryConfig };
export default ZenReporter;
