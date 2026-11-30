import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import {
  getGitBranch,
  getGitCommit,
  SqliteHistoryStore,
  updateReportHtmlFiles,
  writeRunHistory,
} from '@zen-reports/zen-cli';
import type {
  HistoryConfig,
  ResultSummary,
  TestCase,
  TestError,
  TestRun,
  TestSuite,
} from '@zen-reports/zen-core';

export interface ZenVitestReporterOptions {
  /** Output directory for the generated report. */
  outputDir?: string;
  /** Project name displayed in the report. */
  projectName?: string;
  /** Run name displayed in the report header. */
  testRunName?: string;
  /** Whether to persist run history. Defaults to 'auto'. */
  enableHistory?: 'auto' | boolean;
  /** Local or remote history configuration. */
  history?: HistoryConfig;
}

export interface VitestErrorLike {
  name?: string;
  message?: string;
  stack?: string;
}

export interface VitestTestCaseResult {
  state: 'passed' | 'failed' | 'skipped' | 'pending';
  errors?: readonly VitestErrorLike[];
}

export interface VitestTestCase {
  id?: string;
  name: string;
  fullName?: string;
  module?: { moduleId: string };
  project?: { name?: string };
  diagnostic?: () => { duration?: number; retryCount?: number } | undefined;
  result: () => VitestTestCaseResult;
}

export interface VitestUserConsoleLog {
  content: string;
  type: 'stdout' | 'stderr';
  taskId?: string;
}

export interface VitestTestModule {
  moduleId: string;
}

export interface VitestContext {
  config?: {
    name?: string;
    maxWorkers?: number;
  };
}

/**
 * Reads a git config or rev-parse value safely.
 *
 * @param cmd - The git command to execute.
 * @returns The trimmed output or undefined if unavailable.
 */
function readGitValue(cmd: string): string | undefined {
  try {
    const out = execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Normalizes a Vitest moduleId to a workspace-relative path.
 *
 * @param rawModuleId - The raw moduleId from Vitest.
 * @returns The normalized relative path or 'unknown'.
 */
function normalizeModuleId(rawModuleId?: string): string {
  const id = rawModuleId ?? 'unknown';
  return id !== 'unknown' && path.isAbsolute(id) ? path.relative(process.cwd(), id) : id;
}

/**
 * Maps a Vitest test state to a Zen Reports TestCase status.
 *
 * @param state - The Vitest test case state.
 * @returns The normalized Zen Reports status.
 */
function mapVitestState(state: VitestTestCaseResult['state']): TestCase['status'] {
  if (state === 'passed') return 'passed';
  if (state === 'failed') return 'failed';
  return 'skipped';
}

/**
 * Maps Vitest error objects to Zen Reports TestError entries.
 *
 * @param errors - Optional array of Vitest error objects.
 * @returns An array of normalized TestError objects.
 */
function mapVitestErrors(errors?: readonly VitestErrorLike[]): TestError[] {
  if (!errors || errors.length === 0) return [];
  return errors.map((err) => ({
    name: err.name ?? 'Error',
    message: err.message ?? '',
    stack: err.stack ?? '',
    location: null,
    snippet: '',
    cause: null,
  }));
}

/**
 * Vitest reporter for Zen Reports.
 */
export class ZenVitestReporter {
  /** Configuration options resolved from the Vitest reporter config. */
  readonly options: ZenVitestReporterOptions;
  private startTime = '';
  private startMs = 0;
  private workers: number | undefined;
  private projectName: string | undefined;
  private readonly suitesByModule = new Map<string, TestSuite>();
  private readonly logsByTaskId = new Map<string, { stdout: string[]; stderr: string[] }>();
  private readonly summaryCounts = {
    total: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
  };

  /**
   * Creates a new ZenVitestReporter instance.
   *
   * @param options - Configuration options for the Vitest reporter.
   */
  constructor(options: ZenVitestReporterOptions = {}) {
    this.options = options;
  }

  /**
   * Called when Vitest initializes the reporter.
   *
   * @param vitest - The Vitest context object.
   * @returns {void}
   */
  onInit(vitest?: VitestContext): void {
    this.startMs = Date.now();
    this.startTime = new Date(this.startMs).toISOString();
    this.workers = vitest?.config?.maxWorkers;
    this.projectName = this.options.projectName ?? vitest?.config?.name;
  }

  /**
   * Called when a test logs to stdout or stderr.
   *
   * @param log - The console log event from Vitest.
   * @returns {void}
   */
  onUserConsoleLog(log: VitestUserConsoleLog): void {
    if (!log.taskId) return;
    let entry = this.logsByTaskId.get(log.taskId);
    if (!entry) {
      entry = { stdout: [], stderr: [] };
      this.logsByTaskId.set(log.taskId, entry);
    }
    if (log.type === 'stderr') {
      entry.stderr.push(log.content);
    } else {
      entry.stdout.push(log.content);
    }
  }

  /**
   * Called when a Vitest test case finishes.
   *
   * @param testCase - The completed Vitest test case.
   * @returns {void}
   */
  onTestCaseResult(testCase: VitestTestCase): void {
    const result = testCase.result();
    const status = mapVitestState(result.state);
    const moduleId = normalizeModuleId(testCase.module?.moduleId);
    const diagnostic = testCase.diagnostic?.();
    const duration = Math.round(diagnostic?.duration ?? 0);
    const retryCount = diagnostic?.retryCount ?? 0;
    const mappedErrors = mapVitestErrors(result.errors);
    const logs = testCase.id ? this.logsByTaskId.get(testCase.id) : undefined;
    const isFlakyPass = status === 'passed' && (retryCount > 0 || mappedErrors.length > 0);
    const attempts = retryCount > 0 ? retryCount + 1 : isFlakyPass ? 2 : 1;

    this.summaryCounts.total += 1;
    if (status === 'passed') this.summaryCounts.passed += 1;
    else if (status === 'failed') this.summaryCounts.failed += 1;
    else this.summaryCounts.skipped += 1;

    const mappedCase: TestCase = {
      title: testCase.name,
      parent: moduleId,
      project: testCase.project?.name || this.projectName || 'vitest',
      fileName: moduleId,
      status,
      duration,
      errors: isFlakyPass ? [] : mappedErrors,
      ...(logs && logs.stdout.length > 0 ? { stdout: logs.stdout } : {}),
      ...(logs && logs.stderr.length > 0 ? { stderr: logs.stderr } : {}),
      ...(attempts > 1 ? { attempts } : {}),
      ...(isFlakyPass && mappedErrors.length > 0
        ? {
            failedAttempts: mappedErrors.map((err) => ({
              status: 'failed' as const,
              duration: 0,
              error: err,
            })),
          }
        : {}),
    };

    const existingSuite = this.suitesByModule.get(moduleId);
    if (existingSuite) {
      existingSuite.cases.push(mappedCase);
    } else {
      this.suitesByModule.set(moduleId, {
        title: moduleId,
        cases: [mappedCase],
      });
    }
  }

  /**
   * Called when a Vitest test module finishes.
   *
   * @param testModule - The completed Vitest test module.
   * @returns {void}
   */
  onTestModuleEnd(testModule: VitestTestModule): void {
    const moduleId = normalizeModuleId(testModule.moduleId);
    if (!this.suitesByModule.has(moduleId)) {
      this.suitesByModule.set(moduleId, {
        title: moduleId,
        cases: [],
      });
    }
  }

  /**
   * Called when the Vitest test run finishes.
   *
   * @returns {Promise<void>}
   */
  async onTestRunEnd(): Promise<void> {
    const suites = Array.from(this.suitesByModule.values());
    const allCases = suites.flatMap((suite) => suite.cases);
    const totalSequentialDuration = allCases.reduce((acc, c) => acc + c.duration, 0);
    const gitBranch = getGitBranch();
    const gitCommit = getGitCommit().short;
    const executorName = readGitValue('git config user.name');
    const executorEmail = readGitValue('git config user.email');

    const endMs = Date.now();
    const summary: ResultSummary = {
      total: this.summaryCounts.total,
      passed: this.summaryCounts.passed,
      failed: this.summaryCounts.failed,
      skipped: this.summaryCounts.skipped,
      timedOut: 0,
      startTime: this.startTime || new Date(endMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      duration: this.startMs > 0 ? endMs - this.startMs : 0,
      totalSequentialDuration,
      numberOfProjects: new Set(allCases.map((c) => c.project)).size || 1,
      workers: this.workers,
      gitBranch,
      gitCommit,
    };

    const outputDir = path.resolve(this.options.outputDir ?? 'zen-report');
    fs.mkdirSync(outputDir, { recursive: true });

    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const candidateTemplates = [
      path.join(currentDir, 'index.html'),
      path.resolve(currentDir, '../../dist/index.html'),
    ];
    const templatePath = candidateTemplates.find((p) => fs.existsSync(p));
    if (templatePath) {
      fs.copyFileSync(templatePath, path.join(outputDir, 'index.html'));
    }

    const testRun: TestRun = {
      summary,
      suites,
      projectName: this.projectName,
      testRunName: this.options.testRunName ?? this.projectName ?? 'Vitest Test Run',
      executorName,
      executorEmail,
      outputDir,
      enableHistory: this.options.enableHistory ?? 'auto',
      history: this.options.history,
    };

    updateReportHtmlFiles(outputDir, { testRun });

    if (this.options.enableHistory !== false && this.options.history !== false) {
      const localHistoryOpts =
        typeof this.options.history === 'object' &&
        this.options.history !== null &&
        this.options.history.mode === 'local'
          ? this.options.history
          : undefined;

      await writeRunHistory({
        startTime: summary.startTime,
        testRunName: this.projectName ?? 'Vitest Run',
        executorName,
        executorEmail,
        projectName: this.projectName ?? 'vitest',
        outputDir,
        summary,
        endedAt: summary.endTime,
        testCases: allCases,
        historyConfig: this.options.history,
        maxRuns: localHistoryOpts?.maxRuns,
        windowSize: localHistoryOpts?.windowSize,
      });

      const dbPath = path.join(outputDir, 'history.db');
      if (fs.existsSync(dbPath)) {
        const store = new SqliteHistoryStore({ dbPath });
        try {
          const historyPayload = await store.getHistoryData(localHistoryOpts?.windowSize);
          fs.writeFileSync(
            path.join(outputDir, 'history.json'),
            JSON.stringify(historyPayload),
            'utf8'
          );
        } finally {
          await store.close();
        }
      }
    }
  }
}

export default ZenVitestReporter;
