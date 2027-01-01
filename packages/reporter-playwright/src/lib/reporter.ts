import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';
import * as fs from 'fs';
import * as path from 'path';
import {
  getExecutionEnvironment,
  getGitBranch,
  getGitCommit,
  getOsName,
  getPlaywrightVersion,
  resolveConfig,
  resolvePostRunCoveragePayload,
  writeRunHistory,
  type ReporterConfig,
} from '@zen-reports/zen-runtime';
import { createPlaywrightCoverageCollector } from '@zen-reports/zen-coverage/playwright';
import { processAttachments } from './attachmentManager';
import {
  convertPlaywrightSteps,
  evaluateCoverageThresholds,
  formatZenMessage,
  sanitizeAnsi,
  setFsModule,
  createReporterErrorLogger,
  generateTerminalSummaryTable,
  logSystemNotices,
} from '@zen-reports/zen-core';
import type { ErrorLogger } from '@zen-reports/zen-core';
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
  CoverageReportPayload,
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

export { resolveConfig };
export type { ReporterConfig };

export { defineConfig } from '@zen-reports/zen-core';
export type { ZenReporterOptions } from '@zen-reports/zen-core';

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
  private errorLogger?: ErrorLogger;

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
      executionEnvironment: getExecutionEnvironment(),
      testEnvironment: this.reportConfig.testEnvironment,
    };
  }

  /**
   * Playwright lifecycle hook called before running tests. Resolves the reporter
   * configuration and, when fatal `configErrors` are present (e.g. remote history
   * missing a required `apiKey` or `projectId`), writes them to stderr and exits
   * before any test executes instead of failing ingestion at the end of the run.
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
    const configWarnings = this.reportConfig.configWarnings ?? [];
    const configErrors = this.reportConfig.configErrors ?? [];

    this.errorLogger = createReporterErrorLogger(this.reportConfig, 'playwright');

    if (configErrors.length > 0) {
      // Fail fast before any test executes. Playwright catches reporter lifecycle
      // throws (Multiplexer._wrap) and continues the run, so the process must exit
      // directly. Warnings and errors are written together in one synchronous
      // fs.writeSync so piped output stays ordered and intact — console.warn would
      // buffer asynchronously and could be lost before the exit flushes.
      fs.writeSync(2, formatFatalConfigOutput(configWarnings, configErrors));
      process.exit(1);
    }

    // No config errors: surface warnings normally. The run continues, so
    // console.warn buffering drains on its own.
    for (const warning of configWarnings) {
      console.warn(formatZenMessage('warning', warning));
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
        ? convertPlaywrightSteps(result.steps, fs, [process.cwd()])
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
      '\n\x1b[33m⚡\x1b[0m Zen Reports: Processing test results and generating report...'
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

    let coveragePayload: CoverageReportPayload | undefined;
    const covCfg = this.reportConfig.coverage;
    if (covCfg?.enabled) {
      // Prefer raw V8 chunks from the current run over any stale coverage-final.json on disk.
      const covOutDir = path.resolve(process.cwd(), covCfg.outputDir ?? 'coverage-e2e');
      const rawDir = path.join(covOutDir, '.zen-coverage-raw');
      const hasRawChunks =
        fs.existsSync(rawDir) && fs.readdirSync(rawDir).some((f) => f.endsWith('.json'));

      if (hasRawChunks) {
        try {
          const collector = createPlaywrightCoverageCollector({
            outputDir: covOutDir,
            formats: covCfg.formats ?? ['cli', 'json', 'html'],
            include: covCfg.include,
            exclude: covCfg.exclude,
            thresholds: covCfg.thresholds,
          });
          coveragePayload = await collector.generate();
        } catch (covErr) {
          this.errorLogger?.log(
            'WARN',
            'Report Generation',
            'Failed to generate Playwright coverage report',
            covErr
          );
        }
      } else {
        coveragePayload =
          resolvePostRunCoveragePayload(
            covCfg,
            process.cwd(),
            this.reportConfig.outputDir,
            'playwright',
            Number.isFinite(startTimeMs) ? startTimeMs : undefined
          ) ?? undefined;
        if (coveragePayload && covCfg.thresholds) {
          const passed = evaluateCoverageThresholds(coveragePayload.summary, covCfg.thresholds);
          coveragePayload = {
            ...coveragePayload,
            thresholds: covCfg.thresholds,
            thresholdPassed: passed,
          };
          if (passed === false) {
            process.exitCode = 1;
          }
        }
      }
    }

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
        testEnvironment: this.reportConfig.testEnvironment,
        projectName: this.reportConfig.projectName,
        shard: this.config?.shard,
        outputDir: this.reportConfig.outputDir,
        runner: 'playwright' as const,
        summary,
        endedAt: endTime,
        testCases: this.testCases,
        stepCategories,
        historyConfig: this.reportConfig.history,
        maxRuns: historyOptions?.maxRuns,
        windowSize: historyOptions?.windowSize,
        configWarnings: this.reportConfig.configWarnings,
        systemNotices: this.reportConfig.systemNotices,
        coverage: coveragePayload,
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
              mode: this.reportConfig.history.mode ?? 'local',
              ...(this.reportConfig.history.mode === 'remote'
                ? {
                    serverUrl: this.reportConfig.history.serverUrl,
                    projectId: this.reportConfig.history.projectId,
                  }
                : {}),
            }
          : {
              mode: this.reportConfig.history === false ? 'off' : 'local',
            };
      fs.writeFileSync(
        path.join(resolvedOutDir, '.zen-config.json'),
        JSON.stringify(
          {
            outputDir: this.reportConfig.outputDir,
            projectName: this.reportConfig.projectName,
            history: historyMeta,
          },
          null,
          2
        )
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
      runner: 'playwright',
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

    await generateHtmlReport(outputDir, reportData, summary, {
      outputDir: this.reportConfig.outputDir,
      packageManager: this.reportConfig.packageManager,
      enableHistory: this.reportConfig.enableHistory,
      singleSummaryFile: this.reportConfig.singleSummaryFile,
      openAutomatically: this.reportConfig.openAutomatically,
      testEnvironment: this.reportConfig.testEnvironment,
      history: this.reportConfig.history,
    });

    logSystemNotices(this.errorLogger, this.reportConfig.systemNotices);

    const summaryLine = this.errorLogger?.getSummaryLine();
    if (summaryLine) {
      console.error(`\n${summaryLine}`);
    }
  }
}

/**
 * Formats startup config warnings, fatal config errors, and the abort banner
 * into a single newline-terminated stderr payload.
 *
 * @param configWarnings - Non-fatal configuration warning messages.
 * @param configErrors - Fatal configuration error messages.
 * @returns Combined stderr output string ending with a newline.
 */
export function formatFatalConfigOutput(configWarnings: string[], configErrors: string[]): string {
  const lines = [
    ...configWarnings.map((warning) => formatZenMessage('warning', warning)),
    ...configErrors.map((configError) => formatZenMessage('error', configError)),
    'Zen Reports: invalid configuration — aborting before the test run.',
    '',
  ];
  return lines.join('\n');
}

export { getShowReportCommand } from './htmlReportGenerator';
export type { DisabledHistoryConfig, HistoryConfig, LocalHistoryConfig, RemoteHistoryConfig };
export default ZenReporter;
