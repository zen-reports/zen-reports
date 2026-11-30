import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  type FullConfig,
  type FullResult,
  type Location,
  type Suite,
  type TestCase,
  type TestResult,
  type TestStep,
} from '@playwright/test/reporter';
import type { ReportData, TestSuite } from '@zen-reports/zen-core';
import ZenReporter from '../src/lib/reporter';

/**
 * Creates an isolated temporary report directory.
 *
 * @returns Absolute path of the newly created directory.
 */
export function mktemp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'zen-reporter-pw-'));
}

/**
 * Removes a temporary directory tree.
 *
 * @param dir - Directory to remove.
 * @returns void
 */
export function rm(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * Builds a minimal Playwright Suite mock.
 *
 * @param type - Suite type in the Playwright hierarchy.
 * @param title - Suite title.
 * @param parent - Parent suite, if any.
 * @param projectName - Project name returned by `project()`.
 * @param location - File location for the suite; omit to leave it undefined.
 * @returns A Suite-compatible mock.
 */
export function makeSuite(
  type: Suite['type'],
  title: string,
  parent: Suite | undefined,
  projectName: string,
  location?: Location
): Suite {
  return {
    type,
    title,
    parent,
    location,
    project: (() => ({ name: projectName })) as unknown as Suite['project'],
    allTests: () => [] as TestCase[],
    entries: () => [] as (TestCase | Suite)[],
    titlePath: () => [title],
    suites: [],
    tests: [],
  } as unknown as Suite;
}

/**
 * Builds a root suite whose `allTests()` returns the provided cases.
 *
 * @param cases - Test cases contained in the run.
 * @returns A root Suite-compatible mock.
 */
export function makeRootSuite(cases: TestCase[]): Suite {
  return {
    type: 'root',
    title: '',
    parent: undefined,
    location: undefined,
    project: () => undefined,
    allTests: () => cases,
    entries: () => [] as (TestCase | Suite)[],
    titlePath: () => [],
    suites: [],
    tests: [],
  } as unknown as Suite;
}

export interface TestCaseMockOptions {
  id: string;
  title: string;
  parent: Suite;
  file?: string;
  location?: Location;
  tags?: string[];
  annotations?: TestCase['annotations'];
  retries?: number;
}

/**
 * Builds a minimal Playwright TestCase mock.
 *
 * @param options - Case identity, parent suite, location, tags, annotations and retries.
 * @returns A TestCase-compatible mock.
 */
export function makeTestCase(options: TestCaseMockOptions): TestCase {
  const location =
    options.location ?? (options.file ? { file: options.file, line: 1, column: 1 } : undefined);
  return {
    id: options.id,
    title: options.title,
    parent: options.parent,
    location,
    tags: options.tags ?? [],
    annotations: options.annotations ?? [],
    retries: options.retries ?? 0,
  } as unknown as TestCase;
}

export interface ResultMockOptions {
  status: TestResult['status'];
  duration?: number;
  retry?: number;
  steps?: TestStep[];
  stdout?: (string | Buffer)[];
  stderr?: (string | Buffer)[];
  attachments?: TestResult['attachments'];
  error?: TestResult['error'];
}

/**
 * Builds a minimal Playwright TestResult mock.
 *
 * @param options - Result status, duration, retry index, steps, streams and error.
 * @returns A TestResult-compatible mock.
 */
export function makeResult(options: ResultMockOptions): TestResult {
  return {
    status: options.status,
    duration: options.duration ?? 0,
    retry: options.retry ?? 0,
    steps: options.steps ?? [],
    stdout: options.stdout ?? [],
    stderr: options.stderr ?? [],
    attachments: options.attachments ?? [],
    error: options.error,
  } as unknown as TestResult;
}

/**
 * Recursively collects every test case from a parsed report.
 *
 * @param data - Parsed ReportData.
 * @returns All cases flattened across suites and sub-suites.
 */
export function collectCases(data: ReportData): TestSuite['cases'] {
  const out: TestSuite['cases'] = [];
  const walk = (suite: TestSuite): void => {
    out.push(...suite.cases);
    for (const sub of suite.subSuites ?? []) {
      walk(sub);
    }
  };
  for (const suite of data.testRun.suites) {
    walk(suite);
  }
  return out;
}

/**
 * Finds a case by title in a parsed report.
 *
 * @param data - Parsed ReportData.
 * @param title - Case title to locate.
 * @returns The matching case, or undefined when absent.
 */
export function findCase(data: ReportData, title: string) {
  return collectCases(data).find((c) => c.title === title);
}

export interface DriveOptions {
  outputDir: string;
  cases: TestCase[];
  events: { test: TestCase; result: TestResult }[];
  fullResult?: FullResult;
  configOptions?: Record<string, unknown>;
}

/**
 * Drives a ZenReporter through the full Playwright lifecycle and returns the parsed report.
 *
 * @param options - Output directory, the run's cases, ordered begin/end events and extra config options.
 * @returns The parsed ReportData written to report.json.
 */
export async function driveReporter(options: DriveOptions): Promise<ReportData> {
  const config = {
    projects: [{ name: 'chromium' }],
    workers: 2,
    // Point the config anchor at a directory without a zen.config.json so no
    // project config is discovered; the walk-up stops at / and never reaches cwd.
    configFile: path.join(options.outputDir, 'playwright.config.ts'),
    shard: 0,
  } as unknown as FullConfig;

  const reporter = new ZenReporter({
    outputDir: options.outputDir,
    enableHistory: false,
    openAutomatically: 'never',
    ...(options.configOptions ?? {}),
  });

  reporter.onBegin(config, makeRootSuite(options.cases));
  for (const event of options.events) {
    reporter.onTestBegin(event.test, event.result);
    reporter.onTestEnd(event.test, event.result);
  }
  const fullResult: FullResult = options.fullResult ?? ({ status: 'passed' } as FullResult);
  await reporter.onEnd(fullResult);

  const raw = fs.readFileSync(path.join(options.outputDir, 'report.json'), 'utf8');
  return JSON.parse(raw) as ReportData;
}
