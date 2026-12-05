/**
 * Unit tests for the ZenVitestReporter itself.
 *
 * These are passing unit tests (no failing fixtures): they drive the
 * reporter's Vitest hooks with mock test cases and assert on the report
 * data embedded into the generated `index.html`.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReportData } from '@zen-reports/zen-core';
import {
  ZenVitestReporter,
  type VitestErrorLike,
  type VitestTestCase,
  type VitestTestCaseResult,
  type VitestTestAnnotation,
} from '../src/lib/reporter.ts';

/**
 * Options for building a mock VitestTestCase.
 */
interface MockTestCaseOptions {
  /** Vitest task id (used for console log attachment). */
  id?: string;
  /** Test case name. */
  name: string;
  /** Final Vitest state for the test case. */
  state: VitestTestCaseResult['state'];
  /** Errors reported by the test case. */
  errors?: VitestErrorLike[];
  /** Module id of the test case. */
  moduleId?: string;
  /** Project name attached to the test case. */
  projectName?: string;
  /** Vitest tags applied to the test case. */
  tags?: string[];
  /** Annotations recorded via `context.annotate` in the test case. */
  annotations?: VitestTestAnnotation[];
  /** Duration in milliseconds reported by the diagnostics. */
  duration?: number;
  /** Number of retries reported by the diagnostics. */
  retryCount?: number;
}

/**
 * Builds a minimal VitestTestCase mock for driving the reporter hooks.
 *
 * @param options - Fields to populate on the mock.
 * @returns A VitestTestCase-compatible mock object.
 */
function makeTestCase(options: MockTestCaseOptions): VitestTestCase {
  const errors = options.errors ?? [];
  const annotations = options.annotations;
  return {
    id: options.id,
    name: options.name,
    fullName: options.name,
    module: { moduleId: options.moduleId ?? 'unknown' },
    project: { name: options.projectName },
    tags: options.tags,
    annotations: annotations ? () => annotations : undefined,
    diagnostic: () => ({ duration: options.duration ?? 0, retryCount: options.retryCount ?? 0 }),
    result: () => ({ state: options.state, errors }),
  };
}

/**
 * Options for driving the reporter through a synthetic Vitest run.
 */
interface DriveOptions {
  /** Output directory for the generated report. */
  outputDir: string;
  /** Project name option for the reporter. */
  projectName?: string;
  /** Run name option for the reporter. */
  testRunName?: string;
  /** Whether to persist run history (defaults to false in these tests). */
  enableHistory?: 'auto' | boolean;
  /** Test cases to feed through `onTestCaseResult`. */
  cases: VitestTestCase[];
  /** Module ids to feed through `onTestModuleEnd`. */
  modules?: string[];
  /** Console logs to feed through `onUserConsoleLog`. */
  logs?: { taskId?: string; type: 'stdout' | 'stderr'; content: string }[];
}

/**
 * Drives a reporter instance through its Vitest hooks and returns the
 * report data parsed from the generated `index.html`.
 *
 * @param options - Cases, modules and logs to feed through the hooks.
 * @returns The parsed ReportData.
 */
async function driveReporter(options: DriveOptions): Promise<ReportData> {
  const reporter = new ZenVitestReporter({
    outputDir: options.outputDir,
    projectName: options.projectName,
    testRunName: options.testRunName,
    enableHistory: options.enableHistory ?? false,
  });
  reporter.onInit();
  for (const log of options.logs ?? []) {
    reporter.onUserConsoleLog(log);
  }
  for (const testCase of options.cases) {
    reporter.onTestCaseResult(testCase);
  }
  for (const moduleId of options.modules ?? []) {
    reporter.onTestModuleEnd({ moduleId });
  }
  await reporter.onTestRunEnd();

  const html = readFileSync(path.join(options.outputDir, 'index.html'), 'utf8');
  const match = html.match(
    /<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!match) {
    throw new Error('report-data script should be embedded in index.html');
  }
  return JSON.parse(match[1] as string) as ReportData;
}

let outputDir: string;

beforeAll(() => {
  const tmpBase = path.join(process.cwd(), 'test-results');
  mkdirSync(tmpBase, { recursive: true });
  outputDir = mkdtempSync(path.join(tmpBase, 'zen-reporter-vitest-'));
});

afterAll(() => {
  rmSync(outputDir, { recursive: true, force: true });
});

describe('ZenVitestReporter status mapping', { tags: ['reporter'] }, () => {
  it('maps passed/failed/skipped/pending states to report statuses', async () => {
    const data = await driveReporter({
      outputDir,
      cases: [
        makeTestCase({ name: 'passes', state: 'passed', moduleId: 'tests/a.test.ts' }),
        makeTestCase({ name: 'fails', state: 'failed', moduleId: 'tests/a.test.ts' }),
        makeTestCase({ name: 'skipped', state: 'skipped', moduleId: 'tests/a.test.ts' }),
        makeTestCase({ name: 'todo', state: 'pending', moduleId: 'tests/a.test.ts' }),
      ],
    });
    const run = data.testRun;
    expect(run.suites).toHaveLength(1);
    const statuses = run.suites[0].cases.map((c) => c.status);
    expect(statuses).toEqual(['passed', 'failed', 'skipped', 'skipped']);
    expect(run.summary.total).toBe(4);
    expect(run.summary.passed).toBe(1);
    expect(run.summary.failed).toBe(1);
    expect(run.summary.skipped).toBe(2);
  });

  it('groups cases per module and creates empty suites for module-end', async () => {
    const absoluteModule = path.resolve(process.cwd(), 'tests/b.test.ts');
    const data = await driveReporter({
      outputDir,
      cases: [
        makeTestCase({ name: 'one', state: 'passed', moduleId: absoluteModule }),
        makeTestCase({ name: 'two', state: 'passed', moduleId: absoluteModule }),
        makeTestCase({ name: 'three', state: 'passed', moduleId: 'tests/c.test.ts' }),
      ],
      modules: [absoluteModule, 'tests/c.test.ts', 'tests/empty.test.ts'],
    });
    const run = data.testRun;
    expect(run.suites).toHaveLength(3);
    const caseCounts = Object.fromEntries(run.suites.map((s) => [s.title, s.cases.length]));
    expect(caseCounts).toEqual({
      'tests/b.test.ts': 2,
      'tests/c.test.ts': 1,
      'tests/empty.test.ts': 0,
    });
    expect(run.suites[0].cases[0].fileName).toBe('tests/b.test.ts');
  });
});

describe('ZenVitestReporter error mapping', { tags: ['reporter'] }, () => {
  it('maps Vitest errors to Zen Reports TestError entries', async () => {
    const data = await driveReporter({
      outputDir,
      cases: [
        makeTestCase({
          name: 'fails with error',
          state: 'failed',
          moduleId: 'tests/d.test.ts',
          errors: [
            {
              name: 'AssertionError',
              message: 'expected 1 to equal 2',
              stack: 'AssertionError: expected 1 to equal 2\n    at tests/d.test.ts:3:5',
            },
          ],
        }),
        makeTestCase({ name: 'fails without error', state: 'failed', moduleId: 'tests/d.test.ts' }),
      ],
    });
    const [withError, withoutError] = data.testRun.suites[0].cases;
    expect(withError.errors).toHaveLength(1);
    expect(withError.errors?.[0]).toMatchObject({
      name: 'AssertionError',
      message: 'expected 1 to equal 2',
      location: null,
      snippet: '',
      cause: null,
    });
    expect(withoutError.errors).toEqual([]);
  });
});

describe('ZenVitestReporter retry synthesis', { tags: ['reporter'] }, () => {
  it('synthesizes attempts and failedAttempts for a passed-after-retry case', async () => {
    const data = await driveReporter({
      outputDir,
      cases: [
        makeTestCase({
          name: 'flaky pass',
          state: 'passed',
          moduleId: 'tests/e.test.ts',
          retryCount: 1,
          errors: [{ name: 'AssertionError', message: 'first attempt failed' }],
        }),
        makeTestCase({ name: 'plain pass', state: 'passed', moduleId: 'tests/e.test.ts' }),
      ],
    });
    const [flaky, plain] = data.testRun.suites[0].cases;
    expect(flaky.attempts).toBe(2);
    expect(flaky.errors).toEqual([]);
    expect(flaky.failedAttempts).toHaveLength(1);
    expect(flaky.failedAttempts?.[0].status).toBe('failed');
    expect(flaky.failedAttempts?.[0].error?.message).toBe('first attempt failed');
    expect(plain.attempts).toBeUndefined();
  });
});

describe('ZenVitestReporter console capture', { tags: ['reporter'] }, () => {
  it('attaches captured stdout/stderr logs to the matching case', async () => {
    const data = await driveReporter({
      outputDir,
      logs: [
        { taskId: 't1', type: 'stdout', content: 'hello' },
        { taskId: 't1', type: 'stderr', content: 'boom' },
        { type: 'stdout', content: 'orphan log without a task id' },
      ],
      cases: [
        makeTestCase({ id: 't1', name: 'logs', state: 'passed', moduleId: 'tests/f.test.ts' }),
        makeTestCase({ id: 't2', name: 'no logs', state: 'passed', moduleId: 'tests/f.test.ts' }),
      ],
    });
    const [withLogs, withoutLogs] = data.testRun.suites[0].cases;
    expect(withLogs.stdout).toEqual(['hello']);
    expect(withLogs.stderr).toEqual(['boom']);
    expect(withoutLogs.stdout).toBeUndefined();
    expect(withoutLogs.stderr).toBeUndefined();
  });
});

describe('ZenVitestReporter diagnostics and projects', { tags: ['reporter'] }, () => {
  it('maps duration and project from diagnostics and case metadata', async () => {
    const data = await driveReporter({
      outputDir,
      projectName: 'unit-tests',
      cases: [
        makeTestCase({
          name: 'timed',
          state: 'passed',
          moduleId: 'tests/g.test.ts',
          duration: 1234.6,
          projectName: 'insights',
        }),
        makeTestCase({ name: 'no project', state: 'passed', moduleId: 'tests/g.test.ts' }),
      ],
    });
    const [timed, fallback] = data.testRun.suites[0].cases;
    expect(timed.duration).toBe(1235); // Math.round(1234.6)
    expect(timed.project).toBe('insights');
    expect(fallback.project).toBe('unit-tests');
    expect(data.testRun.summary.numberOfProjects).toBe(2);
  });
});

describe('ZenVitestReporter tag mapping', { tags: ['reporter'] }, () => {
  it('carries Vitest tags onto the report TestCase entries', async () => {
    const data = await driveReporter({
      outputDir,
      cases: [
        makeTestCase({
          name: 'tagged',
          state: 'passed',
          moduleId: 'tests/j.test.ts',
          tags: ['flaky', 'insights'],
        }),
        makeTestCase({ name: 'untagged', state: 'passed', moduleId: 'tests/j.test.ts' }),
      ],
    });
    const [tagged, untagged] = data.testRun.suites[0].cases;
    expect(tagged.tags).toEqual(['flaky', 'insights']);
    expect(untagged.tags).toBeUndefined();
  });
});

describe('ZenVitestReporter annotation mapping', { tags: ['reporter'] }, () => {
  it('carries context.annotate annotations onto the report TestCase entries', async () => {
    const data = await driveReporter({
      outputDir,
      cases: [
        makeTestCase({
          name: 'annotated',
          state: 'passed',
          moduleId: 'tests/a.test.ts',
          annotations: [{ type: 'info', message: 'Vitest 5.x test annotation fixture' }],
        }),
        makeTestCase({ name: 'plain', state: 'passed', moduleId: 'tests/a.test.ts' }),
      ],
    });
    const [annotated, plain] = data.testRun.suites[0].cases;
    expect(annotated.annotations).toEqual([
      { type: 'info', description: 'Vitest 5.x test annotation fixture', location: null },
    ]);
    expect(plain.annotations).toBeUndefined();
  });
});

describe('ZenVitestReporter run output', { tags: ['reporter'] }, () => {
  it('writes report data into index.html with run metadata', async () => {
    const data = await driveReporter({
      outputDir,
      projectName: 'unit',
      testRunName: 'Unit Test Run #1',
      cases: [
        makeTestCase({ name: 'a', state: 'passed', moduleId: 'tests/h.test.ts', duration: 10 }),
        makeTestCase({ name: 'b', state: 'failed', moduleId: 'tests/h.test.ts' }),
      ],
    });
    const run = data.testRun;
    expect(run.summary.total).toBe(2);
    expect(run.summary.passed).toBe(1);
    expect(run.summary.failed).toBe(1);
    expect(run.summary.timedOut).toBe(0);
    expect(run.testRunName).toBe('Unit Test Run #1');
    expect(run.projectName).toBe('unit');
    expect(run.summary.startTime).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(run.summary.duration).toBeGreaterThanOrEqual(0);
    expect(run.summary.gitBranch).toBeTruthy();
    expect(run.summary.gitCommit).toBeTruthy();
  });

  it('does not write history when enableHistory is false', async () => {
    await driveReporter({
      outputDir,
      enableHistory: false,
      cases: [makeTestCase({ name: 'x', state: 'passed', moduleId: 'tests/i.test.ts' })],
    });
    expect(existsSync(path.join(outputDir, 'history.db'))).toBe(false);
  });
});
