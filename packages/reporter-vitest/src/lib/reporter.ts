import {
  getExecutionEnvironment,
  getGitBranch,
  getGitCommit,
  getOsName,
  getShowReportCommand,
  getVitestVersion,
  maybeOpenReport,
  processAttachments,
  pruneReportDataForSummary,
  RemoteHistoryStore,
  resolveConfig,
  resolveHistoryDbPath,
  resolvePostRunCoveragePayload,
  SqliteHistoryStore,
  updateReportHtmlFiles,
  writeRunHistory,
  type RawAttachment,
} from '@zen-reports/zen-runtime';
import type {
  Annotation,
  CoverageConfig,
  CoverageReportPayload,
  HistoryConfig,
  ProgressMode,
  ReportData,
  ResultSummary,
  TestCase,
  TestError,
  TestRun,
  TestStatus,
  TestSuite,
} from '@zen-reports/zen-core';
import {
  evaluateCoverageThresholds,
  formatZenMessage,
  countStepCategories,
  generateTerminalSummaryTable,
  buildTerminalFooterHints,
  ProgressPrinter,
  createReporterErrorLogger,
  logSystemNotices,
} from '@zen-reports/zen-core';
import type { ErrorLogger } from '@zen-reports/zen-core';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

export { defineConfig } from '@zen-reports/zen-core';
export type { ZenReporterOptions } from '@zen-reports/zen-core';

/**
 * Options accepted by the Vitest reporter.
 *
 * All shared Zen config file keys (e.g. `theme`, `darkMode`, `singleSummaryFile`,
 * `consoleProgress`, `openAutomatically`) are honored; the subset listed here are
 * the ones documented for inline use in `vitest.config.ts`.
 */
export interface ZenVitestReporterOptions {
  /** Output directory for the generated report. Defaults to `zen-report`. */
  outputDir?: string;
  /** Project name displayed in the report. Defaults to the Vitest project name. */
  projectName?: string;
  /** Run name pattern displayed in the report header. Supports `#{N}` for run number. */
  testRunName?: string;
  /** Whether to generate a single combined summary file. */
  singleSummaryFile?: boolean;
  /** Generates a minimal report: disables history tracking and suppresses analytical charts in the dashboard. */
  minimalReport?: boolean;
  /** Theme name to use in the report UI (e.g. 'Bamboo', 'Olive'). */
  theme?: string;
  /** Dark mode preference. Accepts boolean or 'system' | 'light' | 'dark'. */
  darkMode?: boolean | 'system' | 'light' | 'dark';
  /** Whether to persist run history. Defaults to 'auto'. */
  enableHistory?: 'auto' | boolean;
  /** Local or remote history configuration. */
  history?: HistoryConfig;
  /** Console progress printing style. */
  consoleProgress?: 'auto' | 'line' | 'dot' | boolean;
  /** Whether to open the report automatically after the run. */
  openAutomatically?: 'always' | 'never' | 'on-failure-only';
  /** System-level notices shown in the report header. */
  systemNotices?: string[];
  /** Whether to write the JSONL error log for warnings and errors. Defaults to true. */
  errorLog?: boolean;
  /** Optional code coverage configuration. */
  coverage?: CoverageConfig;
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

export interface VitestTestAnnotation {
  type: string;
  message: string;
  attachment?: unknown;
}

/**
 * Structural mirror of a Vitest `TestAttachment` (vitest 4.0.11+ artifacts API).
 * Vitest string bodies default to base64 unless `bodyEncoding` is 'utf-8';
 * `Uint8Array` bodies arrive as raw bytes.
 */
export interface VitestArtifactAttachment {
  contentType?: string;
  path?: string;
  body?: string | Uint8Array;
  bodyEncoding?: 'base64' | 'utf-8';
}

/**
 * Structural mirror of a Vitest `TestArtifact` (vitest 4.0.11+ artifacts API).
 * All Vitest artifacts extend `TestArtifactBase`, which carries the
 * `attachments` array and an injected `location`.
 */
export interface VitestArtifact {
  type?: string;
  attachments?: readonly VitestArtifactAttachment[];
  location?: { file: string; line: number; column: number };
}

export interface VitestTestCase {
  id?: string;
  name: string;
  fullName?: string;
  module?: { moduleId: string };
  project?: { name?: string };
  tags?: string[];
  /** Getter returning annotations recorded via `context.annotate` during the run. */
  annotations?: () => readonly VitestTestAnnotation[];
  /**
   * Getter returning artifacts (and their attachments) recorded via
   * `recordArtifact` during the run (vitest 4.0.11+); optional so older
   * Vitest versions degrade gracefully.
   */
  artifacts?: () => readonly VitestArtifact[];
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
  /** Root Vite configuration; `configFile` is the resolved `vitest.config.ts` path, if available. */
  viteConfig?: { configFile?: string | null };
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
 * Maps a Vitest test state to the base Zen Reports TestCase status.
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
 * Maps Vitest annotation objects (from `context.annotate`) to Zen Reports Annotation entries.
 *
 * @param annotations - Optional array of Vitest annotation objects.
 * @returns An array of normalized Annotation objects.
 */
function mapVitestAnnotations(annotations?: readonly VitestTestAnnotation[]): Annotation[] {
  if (!annotations || annotations.length === 0) return [];
  return annotations.map((anno) => ({
    type: anno.type ?? 'notice',
    description: anno.message ?? '',
    location: null,
  }));
}

/**
 * Collects raw attachments recorded on a Vitest test case's artifacts.
 *
 * Vitest 4.0.11+ exposes recorded artifacts via `testCase.artifacts()` and
 * pre-copies local attachment files into its `attachmentsDir` before
 * reporting; string bodies default to base64 unless `bodyEncoding` is
 * 'utf-8'. The `artifacts` getter is optional so older Vitest versions
 * degrade gracefully. Attachments are flattened across all recorded
 * artifacts (annotations are not duplicated here; they are already mapped
 * via `testCase.annotations()`).
 *
 * @param testCase - The completed Vitest test case.
 * @returns A flat list of raw attachments across all recorded artifacts.
 */
function collectVitestArtifactAttachments(testCase: VitestTestCase): RawAttachment[] {
  const artifacts = typeof testCase.artifacts === 'function' ? testCase.artifacts() : undefined;
  if (!artifacts || artifacts.length === 0) return [];

  const raw: RawAttachment[] = [];
  for (const artifact of artifacts) {
    for (const att of artifact.attachments ?? []) {
      raw.push({
        // TestAttachment has no display name; derive one from the path or the
        // artifact type so the report UI has a stable file name.
        name: att.path ? path.basename(att.path) : (artifact.type ?? 'artifact'),
        contentType: att.contentType,
        path: att.path,
        // String bodies stay as strings (encoding declared below); Uint8Array
        // bodies pass through unchanged — no copy into Buffer needed.
        body: att.body,
        ...(typeof att.body === 'string' ? { bodyEncoding: att.bodyEncoding ?? 'base64' } : {}),
      });
    }
  }
  return raw;
}

/**
 * Detects a Vitest timeout failure from its error objects.
 *
 * @param errors - Normalized TestError entries for the failed attempt.
 * @returns True when any error indicates a timeout.
 */
function isTimeoutFailure(errors: TestError[]): boolean {
  return errors.some((err) => /time[ds]? ?out/i.test(`${err.name} ${err.message}`));
}

/**
 * Detects an interrupted (aborted) failure from its error objects.
 *
 * @param errors - Normalized TestError entries for the failed attempt.
 * @returns True when any error indicates an abort/interruption.
 */
function isInterruptedFailure(errors: TestError[]): boolean {
  return errors.some((err) => /abort|interrupt/i.test(`${err.name} ${err.message}`));
}

/**
 * Vitest reporter for Zen Reports.
 *
 * Configuration is resolved identically to the Playwright reporter: inline options
 * win field-by-field over an optional `zen.config.ts`/`.js` discovered next to
 * `vitest.config.ts` (walking up towards the working directory). Terminal UX
 * (progress, failure lines, summary table), `report.json`, `summary.html`,
 * `history.db`, and `openAutomatically` all match the Playwright reporter.
 */
export class ZenVitestReporter {
  /** Raw options passed in the Vitest reporter config. */
  readonly options: ZenVitestReporterOptions;
  private startTime = '';
  private startMs = 0;
  private workers: number | undefined;
  private projectName: string | undefined;
  private reportConfig: ReturnType<typeof resolveConfig> | undefined;
  private progressPrinter = new ProgressPrinter();
  private errorLogger?: ErrorLogger;
  private inMemoryCoverage: CoverageReportPayload | null = null;
  private caseSeq = 0;
  private readonly suitesByModule = new Map<string, TestSuite>();
  private readonly logsByTaskId = new Map<string, { stdout: string[]; stderr: string[] }>();
  private readonly summaryCounts = {
    total: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    timedOut: 0,
    interrupted: 0,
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
   * Called when Vitest initializes the reporter. Resolves the reporter configuration,
   * prints any config warnings, and throws when fatal `configErrors` are present
   * (e.g. remote history missing a required `apiKey` or `projectId`) so the run
   * aborts before any test executes instead of failing ingestion at the end.
   *
   * @param vitest - The Vitest context object.
   * @returns {void}
   */
  onInit(vitest?: VitestContext): void {
    this.startMs = Date.now();
    this.startTime = new Date(this.startMs).toISOString();
    this.workers = vitest?.config?.maxWorkers;
    const configFile = vitest?.viteConfig?.configFile;
    const configDir = configFile ? path.dirname(path.resolve(configFile)) : process.cwd();
    this.reportConfig = resolveConfig({ ...this.options }, process.cwd(), configDir);

    this.errorLogger = createReporterErrorLogger(this.reportConfig, 'vitest');

    if (this.reportConfig.configWarnings?.length) {
      for (const warning of this.reportConfig.configWarnings) {
        console.warn(formatZenMessage('warning', warning));
      }
    }

    if (this.reportConfig.configErrors?.length) {
      for (const configError of this.reportConfig.configErrors) {
        console.error(formatZenMessage('error', configError));
      }
      throw new Error('Zen Reports: invalid configuration — aborting before the test run.');
    }

    // Fall back to the Vitest project name only when no project name was resolved:
    // no inline option, no config file entry, and no usable name derivable
    // from the consumer package.json or directory name (built-in default in place).
    if (
      this.reportConfig.projectName === 'Test Automation Project' &&
      !this.options.projectName &&
      vitest?.config?.name
    ) {
      this.reportConfig.projectName = vitest.config.name;
    }
    this.projectName = this.reportConfig.projectName;

    const cp = this.reportConfig.consoleProgress;
    let progressMode: ProgressMode;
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
    this.progressPrinter.init(0, progressMode);

    if (progressMode === 'dot') {
      const workers = this.workers || 1;
      const workerStr = workers === 1 ? '1 worker (serially)' : `${workers} workers (in parallel)`;
      console.log(
        `Running Vitest tests using ${workerStr}\n\nLegend: . passed | F failed | T timed out | I interrupted | ± flaky | s skipped\n`
      );
    }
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
   * Called when a Vitest test case is ready to run; tracks in-flight cases so the
   * line progress renderer can report real worker parallelism.
   *
   * @param testCase - The Vitest test case about to run.
   * @returns {void}
   */
  onTestCaseReady(testCase: VitestTestCase): void {
    const testId = testCase.id ?? `case-${++this.caseSeq}`;
    this.progressPrinter.onWorkerStart(testId);
  }

  /**
   * Called when a Vitest test case finishes.
   *
   * @param testCase - The completed Vitest test case.
   * @returns {void}
   */
  onTestCaseResult(testCase: VitestTestCase): void {
    const result = testCase.result();
    const baseStatus = mapVitestState(result.state);
    const moduleId = normalizeModuleId(testCase.module?.moduleId);
    const diagnostic = testCase.diagnostic?.();
    const duration = Math.round(diagnostic?.duration ?? 0);
    const retryCount = diagnostic?.retryCount ?? 0;
    const mappedErrors = mapVitestErrors(result.errors);
    const logs = testCase.id ? this.logsByTaskId.get(testCase.id) : undefined;
    const mappedAnnotations = mapVitestAnnotations(testCase.annotations?.());
    const isFlakyPass = baseStatus === 'passed' && (retryCount > 0 || mappedErrors.length > 0);
    const attempts = retryCount > 0 ? retryCount + 1 : isFlakyPass ? 2 : 1;

    // Vitest surfaces timeouts and aborted runs as failed results; map them to
    // the dedicated timedOut/interrupted statuses like the Playwright reporter.
    let status: TestCase['status'] = baseStatus;
    if (baseStatus === 'failed') {
      if (isInterruptedFailure(mappedErrors)) status = 'interrupted';
      else if (isTimeoutFailure(mappedErrors)) status = 'timedOut';
    }

    this.summaryCounts.total += 1;
    const attachmentTestId = testCase.id ?? `case-${this.summaryCounts.total}`;
    const mappedAttachments = processAttachments(
      attachmentTestId,
      collectVitestArtifactAttachments(testCase),
      this.reportConfig?.outputDir ?? 'zen-report'
    );
    if (status === 'passed') this.summaryCounts.passed += 1;
    else if (status === 'failed') this.summaryCounts.failed += 1;
    else if (status === 'timedOut') this.summaryCounts.timedOut += 1;
    else if (status === 'interrupted') this.summaryCounts.interrupted += 1;
    else this.summaryCounts.skipped += 1;

    const mappedCase: TestCase = {
      title: testCase.name,
      parent: moduleId,
      project: testCase.project?.name || this.projectName || 'vitest',
      fileName: moduleId,
      status,
      duration,
      steps: [],
      attachments: mappedAttachments ?? [],
      errors: isFlakyPass ? [] : mappedErrors,
      ...(testCase.tags && testCase.tags.length > 0 ? { tags: testCase.tags } : {}),
      ...(mappedAnnotations.length > 0 ? { annotations: mappedAnnotations } : {}),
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

    // Terminal feedback, mirroring the Playwright reporter.
    const shortName = `${moduleId} › ${testCase.name}`;
    const durationStr = duration > 0 ? ` (${duration}ms)` : '';

    if (status === 'failed' || status === 'timedOut' || status === 'interrupted') {
      this.progressPrinter.clearLineProgress();
      if (status === 'timedOut') {
        console.log(`⏱️ [TIMED OUT] ${shortName}${durationStr}`);
      } else if (status === 'interrupted') {
        console.log(`⚡ [INTERRUPTED] ${shortName}${durationStr}`);
      } else {
        console.log(`❌ [FAILED] ${shortName}${durationStr}`);
      }
    } else if (isFlakyPass) {
      this.progressPrinter.clearLineProgress();
      console.log(`🔄 [FLAKY] ${shortName}${durationStr} (passed after ${attempts} attempts)`);
    }

    const dotStatus: TestStatus = isFlakyPass ? 'flaky' : status;
    const testId = testCase.id ?? `case-${this.summaryCounts.total}`;
    this.progressPrinter.onTestComplete(testId, dotStatus, shortName);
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
   * Called by Vitest right before `onTestRunEnd` when coverage generation finishes.
   * Captures canonical `CoverageReportPayload` objects emitted by `@zen-reports/zen-coverage/vitest`.
   *
   * @param coverage - Coverage payload emitted by the active Vitest coverage provider.
   * @returns {void}
   */
  onCoverage(coverage: unknown): void {
    if (
      typeof coverage === 'object' &&
      coverage !== null &&
      !Array.isArray(coverage) &&
      (coverage as Record<string, unknown>).schemaVersion === 1 &&
      typeof (coverage as Record<string, unknown>).summary === 'object' &&
      Array.isArray((coverage as Record<string, unknown>).files)
    ) {
      this.inMemoryCoverage = coverage as CoverageReportPayload;
    }
  }

  /**
   * Called when the Vitest test run finishes.
   *
   * @returns {Promise<void>}
   */
  async onTestRunEnd(): Promise<void> {
    const config = this.reportConfig;
    if (!config) {
      console.error('Zen Vitest Reporter: onInit was not called; report generation skipped.');
      return;
    }

    try {
      const suites = Array.from(this.suitesByModule.values());
      const allCases = suites.flatMap((suite) => suite.cases);
      const totalSequentialDuration = allCases.reduce((acc, c) => acc + c.duration, 0);
      const gitBranch = getGitBranch();
      const gitCommitInfo = getGitCommit();

      const endMs = Date.now();
      const summary: ResultSummary = {
        total: this.summaryCounts.total,
        passed: this.summaryCounts.passed,
        failed: this.summaryCounts.failed,
        skipped: this.summaryCounts.skipped,
        timedOut: this.summaryCounts.timedOut,
        interrupted: this.summaryCounts.interrupted,
        startTime: this.startTime || new Date(endMs).toISOString(),
        endTime: new Date(endMs).toISOString(),
        duration: this.startMs > 0 ? endMs - this.startMs : 0,
        totalSequentialDuration,
        numberOfProjects: new Set(allCases.map((c) => c.project)).size || 1,
        workers: this.workers,
        vitestVersion: getVitestVersion(),
        osName: getOsName(),
        gitBranch,
        gitCommit: gitCommitInfo.short,
        gitCommitFull: gitCommitInfo.full,
        executionEnvironment: getExecutionEnvironment(),
        testEnvironment: config.testEnvironment,
      };

      // Clear the line-mode ticker before the processing banner so its leading
      // newline renders a blank separator line, matching the Playwright reporter.
      this.progressPrinter.clearLineProgress();
      console.log(
        '\n\x1b[33m⚡\x1b[0m Zen Reports: Processing test results and generating report...'
      );

      const stepCategories = countStepCategories(suites);

      const localHistoryOpts =
        typeof config.history === 'object' &&
        config.history !== null &&
        config.history.mode === 'local'
          ? config.history
          : undefined;

      let coveragePayload: CoverageReportPayload | undefined =
        config.coverage?.enabled === false
          ? undefined
          : (this.inMemoryCoverage ??
            resolvePostRunCoveragePayload(
              config.coverage,
              process.cwd(),
              config.outputDir,
              'vitest',
              this.startMs > 0 ? this.startMs : undefined
            ) ??
            undefined);

      if (coveragePayload && config.coverage?.thresholds && !this.inMemoryCoverage) {
        const passed = evaluateCoverageThresholds(
          coveragePayload.summary,
          config.coverage.thresholds
        );
        coveragePayload = {
          ...coveragePayload,
          thresholds: config.coverage.thresholds,
          thresholdPassed: passed,
        };
        if (passed === false) {
          process.exitCode = 1;
        }
      }

      if (config.enableHistory !== false) {
        const updatedSystemNotices = await writeRunHistory({
          startTime: summary.startTime,
          testRunName: config.testRunName,
          rawTestRunName: config.rawTestRunName,
          executorName: config.executorName,
          executorEmail: config.executorEmail,
          testEnvironment: config.testEnvironment,
          projectName: config.projectName,
          outputDir: config.outputDir,
          runner: 'vitest' as const,
          summary,
          endedAt: summary.endTime,
          testCases: allCases,
          stepCategories,
          historyConfig: config.history,
          maxRuns: localHistoryOpts?.maxRuns,
          windowSize: localHistoryOpts?.windowSize,
          configWarnings: config.configWarnings,
          systemNotices: config.systemNotices,
          coverage: coveragePayload,
          onResolvedTestRunName: (resolvedName) => {
            config.testRunName = resolvedName;
          },
        });

        if (updatedSystemNotices) {
          config.systemNotices = updatedSystemNotices;
        }
      }

      const outputDir = path.resolve(process.cwd(), config.outputDir);
      fs.mkdirSync(outputDir, { recursive: true });

      try {
        const historyMeta =
          typeof config.history === 'object' && config.history !== null
            ? {
                mode: config.history.mode ?? 'local',
                ...(config.history.mode === 'remote'
                  ? { serverUrl: config.history.serverUrl, projectId: config.history.projectId }
                  : {}),
              }
            : {
                mode: config.history === false ? 'off' : 'local',
              };
        fs.writeFileSync(
          path.join(outputDir, '.zen-config.json'),
          JSON.stringify(
            {
              outputDir: config.outputDir,
              projectName: config.projectName,
              history: historyMeta,
            },
            null,
            2
          )
        );
      } catch {
        /* ignore non-critical .zen-config.json write errors */
      }

      const testRun: TestRun = {
        summary,
        suites,
        projectName: config.projectName,
        testRunName: config.testRunName,
        rawTestRunName: config.rawTestRunName,
        executorName: config.executorName,
        executorEmail: config.executorEmail,
        theme: config.theme,
        isCustomTheme: config.isCustomTheme,
        darkMode: config.darkMode,
        isCustomDarkMode: config.isCustomDarkMode,
        enableHistory: config.enableHistory,
        history: config.history,
        minimalReport: config.minimalReport,
        outputDir: config.outputDir,
        isCustomOutputDir: config.isCustomOutputDir,
        singleSummaryFile: config.singleSummaryFile,
        openAutomatically: config.openAutomatically,
        runner: 'vitest',
        configWarnings: config.configWarnings,
        systemNotices: config.systemNotices,
      };

      const reportData: ReportData = { testRun };

      const cwd = process.cwd();
      const currentDir = path.dirname(fileURLToPath(import.meta.url));
      const candidateTemplates = [
        path.join(currentDir, 'index.html'),
        path.resolve(currentDir, '../../dist/index.html'),
      ];
      const templatePath = candidateTemplates.find((p) => fs.existsSync(p));
      let templateContent: string | null = null;
      if (templatePath) {
        try {
          templateContent = fs.readFileSync(templatePath, 'utf8');
          fs.copyFileSync(templatePath, path.join(outputDir, 'index.html'));
        } catch {
          templateContent = null;
        }
      }

      updateReportHtmlFiles(outputDir, reportData);

      fs.writeFileSync(
        path.join(outputDir, 'report.json'),
        JSON.stringify(reportData, null, 2),
        'utf8'
      );

      if (config.singleSummaryFile) {
        this.writeSummaryFiles(outputDir, templateContent, reportData);
      }

      if (config.enableHistory !== false) {
        let historyPayload: unknown = null;
        if (
          typeof config.history === 'object' &&
          config.history !== null &&
          config.history.mode === 'remote'
        ) {
          const store = new RemoteHistoryStore(config.history);
          try {
            historyPayload = await store.getHistoryData();
          } catch (err) {
            this.errorLogger?.log(
              'ERROR',
              'Remote Upload',
              `Failed to fetch remote history: ${(err as Error).message}`,
              err
            );
            console.warn(
              `[zen-reporter] Failed to fetch remote history: ${(err as Error).message}`
            );
          } finally {
            await store.close();
          }
        } else {
          const dbPath = resolveHistoryDbPath(cwd, outputDir, config.history);
          if (fs.existsSync(dbPath)) {
            const store = new SqliteHistoryStore({ dbPath });
            try {
              historyPayload = await store.getHistoryData(
                localHistoryOpts?.windowSize !== undefined
                  ? { windowSize: localHistoryOpts.windowSize }
                  : undefined
              );
            } finally {
              await store.close();
            }
          }
        }

        if (historyPayload) {
          fs.writeFileSync(
            path.join(outputDir, 'history.json'),
            JSON.stringify(historyPayload),
            'utf8'
          );
        }
      }

      console.log(`\n✓ Report generated: ${path.join(outputDir, 'index.html')}`);

      this.progressPrinter.clearLineProgress();
      const summaryTable = generateTerminalSummaryTable(
        summary,
        config.projectName,
        config.testRunName,
        config.executorName || config.executorEmail
      );
      console.log('\n' + summaryTable);

      const hasFailure =
        (summary.failed || 0) > 0 || (summary.timedOut || 0) > 0 || (summary.interrupted || 0) > 0;
      const openedAutomatically = maybeOpenReport(
        config.openAutomatically,
        config.outputDir,
        hasFailure
      );
      const isRemote =
        typeof config.history === 'object' &&
        config.history !== null &&
        config.history.mode === 'remote';

      const footerHints = buildTerminalFooterHints(
        config.testEnvironment,
        openedAutomatically
          ? undefined
          : `💡 Run "${getShowReportCommand(config.packageManager, process.cwd(), isRemote)}" to view the report in web browser.`
      );

      if (openedAutomatically) {
        console.log(
          `\n✓ Report opened automatically in your web browser as per configuration.${footerHints.length === 0 ? '\n' : ''}`
        );
      }

      if (footerHints.length > 0) {
        console.log('\n' + footerHints.join('\n') + '\n');
      }
    } catch (err) {
      this.errorLogger?.log(
        'ERROR',
        'Report Generation',
        'Report generation failed, keeping partial outputs',
        err
      );
      console.error('Zen Vitest Reporter: report generation failed, keeping partial outputs:', err);
    }

    logSystemNotices(this.errorLogger, this.reportConfig?.systemNotices);

    const summaryLine = this.errorLogger?.getSummaryLine();
    if (summaryLine) {
      console.error(`\n${summaryLine}`);
    }
  }

  /**
   * Writes `summary.json` and a standalone `summary.html` from the report data.
   *
   * @param outputDir - Report output directory.
   * @param templateContent - Template HTML content, or `null` when no template was found.
   * @param reportData - Complete report data model payload.
   * @returns {void}
   */
  private writeSummaryFiles(
    outputDir: string,
    templateContent: string | null,
    reportData: ReportData
  ): void {
    const summaryJsonPath = path.join(outputDir, 'summary.json');
    const summaryHtmlPath = path.join(outputDir, 'summary.html');
    const prunedSummaryData = pruneReportDataForSummary(reportData);

    try {
      fs.writeFileSync(summaryJsonPath, JSON.stringify(prunedSummaryData, null, 2), 'utf8');

      if (templateContent) {
        const safeSummaryData = JSON.stringify(prunedSummaryData).replace(/</g, '\\u003c');
        const summaryDataScript = `<script id="report-data" type="application/json">${safeSummaryData}</script>`;
        const summaryScript = `<script>window.__ZEN_SUMMARY_ONLY__ = true;</script>`;
        const cleanTemplate = templateContent
          .replace(/<script id="report-data" type="application\/json">[\s\S]*?<\/script>/, '')
          .replace(/<script id="history-data" type="application\/json">[\s\S]*?<\/script>/, '');
        const summaryHtml = cleanTemplate.replace(
          '</head>',
          `${summaryDataScript}\n${summaryScript}\n</head>`
        );
        fs.writeFileSync(summaryHtmlPath, summaryHtml, 'utf8');
        console.log(`✓ Standalone Summary generated: ${summaryHtmlPath}`);
      }
    } catch (err) {
      console.warn('Failed to generate standalone summary files:', err);
    }
  }
}

export default ZenVitestReporter;
