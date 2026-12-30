import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import type { FullConfig, FullResult, TestCase, TestStep } from '@playwright/test/reporter';
import {
  driveReporter,
  findCase,
  makeResult,
  makeRootSuite,
  makeSuite,
  makeTestCase,
  mktemp,
  rm,
} from './harness';
import ZenReporter, { formatFatalConfigOutput } from '../src/lib/reporter';

/**
 * Restores an environment variable after a test mutates it, deleting the
 * variable when it was unset before the mutation.
 *
 * @param key - Environment variable name to restore.
 * @param savedValue - The variable's value before the mutation, or undefined when unset.
 * @returns {void}
 */
function restoreEnvVar(key: string, savedValue: string | undefined): void {
  if (savedValue === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = savedValue;
  }
}

test.describe('Playwright ZenReporter (direct lifecycle)', () => {
  test('computes summary counts including flaky, workers and git metadata', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/summary.spec.ts', undefined, 'chromium');
      const rootDesc = makeSuite('describe', 'Root Suite', fileSuite, 'chromium');

      const absFile = path.join(process.cwd(), 'tests/summary.spec.ts');
      const pass = makeTestCase({ id: 't-pass', title: 'pass', parent: rootDesc, file: absFile });
      const fail = makeTestCase({ id: 't-fail', title: 'fail', parent: rootDesc, file: absFile });
      const skip = makeTestCase({ id: 't-skip', title: 'skip', parent: rootDesc, file: absFile });
      const timeout = makeTestCase({
        id: 't-timeout',
        title: 'timeout',
        parent: rootDesc,
        file: absFile,
      });
      const interrupted = makeTestCase({
        id: 't-int',
        title: 'int',
        parent: rootDesc,
        file: absFile,
      });
      const flaky = makeTestCase({
        id: 't-flaky',
        title: 'flaky',
        parent: rootDesc,
        file: absFile,
        retries: 1,
      });

      const data = await driveReporter({
        outputDir: dir,
        cases: [pass, fail, skip, timeout, interrupted, flaky],
        events: [
          { test: pass, result: makeResult({ status: 'passed', duration: 50 }) },
          {
            test: fail,
            result: makeResult({
              status: 'failed',
              duration: 100,
              error: { message: 'boom', stack: 'boom' },
            }),
          },
          { test: skip, result: makeResult({ status: 'skipped' }) },
          { test: timeout, result: makeResult({ status: 'timedOut', duration: 3000 }) },
          { test: interrupted, result: makeResult({ status: 'interrupted' }) },
          {
            test: flaky,
            result: makeResult({
              status: 'failed',
              duration: 100,
              retry: 0,
              error: { message: 'first', stack: 'x' },
            }),
          },
          { test: flaky, result: makeResult({ status: 'passed', duration: 120, retry: 1 }) },
        ],
      });

      const s = data.testRun.summary;
      expect(s.total).toBe(6);
      expect(s.passed).toBe(1);
      expect(s.flaky).toBe(1);
      expect(s.failed).toBe(1);
      expect(s.skipped).toBe(1);
      expect(s.timedOut).toBe(1);
      expect(s.interrupted).toBe(1);
      expect(s.numberOfProjects).toBe(1);
      expect(s.workers).toBe(2);
      // 50 (pass) + 100 (fail) + 0 (skip) + 3000 (timeout) + 0 (interrupted) + 120 (flaky last attempt)
      expect(s.totalSequentialDuration).toBe(3270);
      expect(s.gitBranch).toBeTruthy();
      expect(s.gitCommit).toBeTruthy();
      expect(data.testRun.runner).toBe('playwright');
      // zen.config.ts at the package root sets testRunName to "Unit Tests Run #{N}"
      // The harness drives the reporter into a fresh temp outputDir with history
      // forced off, so no prior runs exist in that directory and resolveRunNumber
      // always resolves to 1; the package config sets the "Unit Tests Run #{N}"
      // pattern, so the name is deterministically "Unit Tests Run #1".
      expect(data.testRun.testRunName).toBe('Unit Tests Run #1');

      const flakyCase = findCase(data, 'flaky');
      expect(flakyCase?.attempts).toBe(2);
      expect(flakyCase?.failedAttempts?.[0]?.error?.message).toBe('first');
    } finally {
      rm(dir);
    }
  });

  test('records describePath and merges tags with the project name', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/nested.spec.ts', undefined, 'chromium');
      const rootDesc = makeSuite('describe', 'Root Suite', fileSuite, 'chromium');
      const suiteA = makeSuite('describe', 'Suite A', rootDesc, 'chromium');

      const absFile = path.join(process.cwd(), 'tests/nested.spec.ts');
      const c = makeTestCase({
        id: 't1',
        title: 'nested',
        parent: suiteA,
        file: absFile,
        tags: ['@alpha', '@beta'],
      });

      const data = await driveReporter({
        outputDir: dir,
        cases: [c],
        events: [{ test: c, result: makeResult({ status: 'passed', duration: 5 }) }],
      });

      const caseModel = findCase(data, 'nested');
      expect(caseModel?.describePath).toEqual(['Root Suite', 'Suite A']);
      expect(caseModel?.tags).toEqual(['alpha', 'beta', 'chromium']);
      expect(caseModel?.parent).toBe('Suite A');
      expect(caseModel?.project).toBe('chromium');
    } finally {
      rm(dir);
    }
  });

  test('derives fileName from absolute location and falls back to unknown file', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/abs.spec.ts', undefined, 'chromium');
      const absCase = makeTestCase({
        id: 't-abs',
        title: 'abs',
        parent: fileSuite,
        file: path.join(process.cwd(), 'tests/abs.spec.ts'),
      });

      const bareParent = makeSuite('file', 'unknown', undefined, 'chromium', undefined);
      const unknownCase = makeTestCase({
        id: 't-unk',
        title: 'unknown',
        parent: bareParent,
        location: undefined,
      });

      const data = await driveReporter({
        outputDir: dir,
        cases: [absCase, unknownCase],
        events: [
          { test: absCase, result: makeResult({ status: 'passed', duration: 5 }) },
          { test: unknownCase, result: makeResult({ status: 'passed', duration: 5 }) },
        ],
      });

      expect(findCase(data, 'abs')?.fileName).toBe('/tests/abs.spec.ts');
      expect(findCase(data, 'unknown')?.fileName).toBe('unknown file');
    } finally {
      rm(dir);
    }
  });

  test('falls back to step duration sum when result duration is zero', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/dur.spec.ts', undefined, 'chromium');
      const c = makeTestCase({ id: 't1', title: 'dur', parent: fileSuite });
      const steps = [
        { title: 'step1', duration: 40 },
        { title: 'step2', duration: 15 },
      ] as unknown as TestStep[];

      const data = await driveReporter({
        outputDir: dir,
        cases: [c],
        events: [{ test: c, result: makeResult({ status: 'passed', duration: 0, steps }) }],
      });

      expect(findCase(data, 'dur')?.duration).toBe(55);
    } finally {
      rm(dir);
    }
  });

  test('normalizes stdout/stderr and strips trailing newlines', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/streams.spec.ts', undefined, 'chromium');
      const c = makeTestCase({ id: 't1', title: 'streams', parent: fileSuite });

      const data = await driveReporter({
        outputDir: dir,
        cases: [c],
        events: [
          {
            test: c,
            result: makeResult({
              status: 'passed',
              duration: 5,
              stdout: ['line1\n', 'line2\n'],
              stderr: [Buffer.from('a\nb\n')],
            }),
          },
        ],
      });

      const caseModel = findCase(data, 'streams');
      expect(caseModel?.stdout).toEqual(['line1', 'line2']);
      expect(caseModel?.stderr).toEqual(['a', 'b']);
    } finally {
      rm(dir);
    }
  });

  test('maps failed-case errors and omits them for passing cases', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/errors.spec.ts', undefined, 'chromium');
      const fail = makeTestCase({ id: 't-fail', title: 'fail', parent: fileSuite });
      const pass = makeTestCase({ id: 't-pass', title: 'pass', parent: fileSuite });

      const data = await driveReporter({
        outputDir: dir,
        cases: [fail, pass],
        events: [
          {
            test: fail,
            result: makeResult({
              status: 'failed',
              duration: 10,
              error: { message: 'boom', stack: 'stacktrace-here' },
            }),
          },
          { test: pass, result: makeResult({ status: 'passed', duration: 10 }) },
        ],
      });

      const failModel = findCase(data, 'fail');
      expect(failModel?.errors).toHaveLength(1);
      expect(failModel?.errors?.[0]).toMatchObject({
        name: 'Error',
        message: 'boom',
        stack: 'stacktrace-here',
      });
      expect(failModel?.status).toBe('failed');

      expect(findCase(data, 'pass')?.errors).toBeUndefined();
    } finally {
      rm(dir);
    }
  });

  test('marks never-run tests as interrupted when the full result is interrupted', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/int.spec.ts', undefined, 'chromium');
      const ran = makeTestCase({ id: 't-ran', title: 'ran', parent: fileSuite });
      const never = makeTestCase({ id: 't-never', title: 'never', parent: fileSuite });

      const data = await driveReporter({
        outputDir: dir,
        cases: [ran, never],
        events: [{ test: ran, result: makeResult({ status: 'passed', duration: 5 }) }],
        fullResult: { status: 'interrupted' } as FullResult,
      });

      expect(findCase(data, 'ran')?.status).toBe('passed');
      expect(findCase(data, 'never')?.status).toBe('interrupted');
      expect(data.testRun.summary.interrupted).toBe(1);
    } finally {
      rm(dir);
    }
  });

  test('persists a body attachment under ./attachments and records its path', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/att.spec.ts', undefined, 'chromium');
      const c = makeTestCase({ id: 'att-case-1', title: 'att', parent: fileSuite });

      const data = await driveReporter({
        outputDir: dir,
        cases: [c],
        events: [
          {
            test: c,
            result: makeResult({
              status: 'passed',
              duration: 5,
              attachments: [
                {
                  name: 'payload',
                  contentType: 'application/json',
                  body: Buffer.from('{"k":"v"}'),
                },
              ],
            }),
          },
        ],
      });

      const caseModel = findCase(data, 'att');
      const att = caseModel?.attachments?.[0];
      expect(att).toBeDefined();
      expect(att?.name).toBe('payload');
      expect(att?.contentType).toBe('application/json');
      // extension resolved from content type (no extension in the original name)
      expect(att?.path).toBe('./attachments/att-case-1_att0.json');
      const written = path.join(dir, 'attachments', 'att-case-1_att0.json');
      expect(fs.existsSync(written)).toBe(true);
      expect(fs.readFileSync(written, 'utf8')).toBe('{"k":"v"}');
    } finally {
      rm(dir);
    }
  });

  test('writes .zen-config.json with the resolved output directory and history mode', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/meta.spec.ts', undefined, 'chromium');
      const c = makeTestCase({ id: 't1', title: 'meta', parent: fileSuite });

      await driveReporter({
        outputDir: dir,
        cases: [c],
        events: [{ test: c, result: makeResult({ status: 'passed', duration: 5 }) }],
      });

      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.zen-config.json'), 'utf8'));
      expect(meta.outputDir).toBe(path.relative(process.cwd(), dir));
      // The harness forces history off, so the meta records the 'off' mode.
      expect(meta.history.mode).toBe('off');
    } finally {
      rm(dir);
    }
  });

  test('aborts at onBegin when remote history mode lacks an explicit projectId', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    const savedProjectId = process.env.ZEN_PROJECT_ID;
    delete process.env.ZEN_PROJECT_ID;
    const originalExit = process.exit;
    const exitSentinel = new Error('zen-reporter-test-exit');
    let exitCode: number | undefined;
    process.exit = (code?: number): never => {
      exitCode = code;
      throw exitSentinel;
    };
    try {
      const reporter = new ZenReporter({
        outputDir: dir,
        history: { mode: 'remote', serverUrl: 'http://localhost:3000', apiKey: 'k' },
        openAutomatically: 'never',
      });
      const config = {
        projects: [],
        workers: 1,
        configFile: path.join(dir, 'playwright.config.ts'),
      } as unknown as FullConfig;
      expect(() => reporter.onBegin(config, makeRootSuite([]))).toThrow(exitSentinel);
      expect(exitCode).toBe(1);
    } finally {
      process.exit = originalExit;
      restoreEnvVar('ZEN_PROJECT_ID', savedProjectId);
      rm(dir);
    }
  });

  test('formatFatalConfigOutput emits warnings, then errors, then the abort banner', () => {
    const output = formatFatalConfigOutput(['warn one'], ['err one']);
    const warnIdx = output.indexOf('[Zen Reports Warning]');
    const errorIdx = output.indexOf('[Zen Reports Error]');
    const abortIdx = output.indexOf(
      'Zen Reports: invalid configuration — aborting before the test run.'
    );
    expect(warnIdx).toBeGreaterThanOrEqual(0);
    expect(errorIdx).toBeGreaterThan(warnIdx);
    expect(abortIdx).toBeGreaterThan(errorIdx);
  });
});

test.describe('consoleProgress wiring', () => {
  /**
   * Captures console.log lines and raw stdout write chunks produced while `fn` runs.
   * @param fn - Drive function executed with output capture enabled.
   * @returns The captured log lines and stdout write chunks.
   */
  async function captureOutput<T>(
    fn: () => Promise<T> | T
  ): Promise<{ logs: string[]; writes: string[] }> {
    const logs: string[] = [];
    const writes: string[] = [];
    const originalLog = console.log;
    const originalWrite = process.stdout.write;
    console.log = (...args: unknown[]): void => {
      logs.push(args.map((arg) => String(arg)).join(' '));
    };
    process.stdout.write = ((chunk: unknown): boolean => {
      writes.push(String(chunk));
      return true;
    }) as unknown as typeof process.stdout.write;
    try {
      await fn();
    } finally {
      console.log = originalLog;
      process.stdout.write = originalWrite;
    }
    return { logs, writes };
  }

  /**
   * Builds one passing test case under a file-level suite for lifecycle drives.
   * @returns The passing test case with its parent suite attached.
   */
  function singlePassingCase(): TestCase {
    const absFile = path.join(process.cwd(), 'tests/progress.spec.ts');
    const fileSuite = makeSuite('file', 'tests/progress.spec.ts', undefined, 'chromium');
    return makeTestCase({ id: 't-pass', title: 'pass', parent: fileSuite, file: absFile });
  }

  /**
   * Runs `fn` with process.stdout.isTTY forced true so TTY-gated progress rendering activates.
   * @param fn - Drive function executed while the TTY stub is active.
   * @returns Whatever `fn` resolves to.
   */
  async function withStdoutTty<T>(fn: () => Promise<T> | T): Promise<T> {
    const descriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
    Object.defineProperty(process.stdout, 'isTTY', {
      value: true,
      configurable: true,
      writable: true,
    });
    try {
      return await fn();
    } finally {
      Object.defineProperty(
        process.stdout,
        'isTTY',
        descriptor ?? { value: undefined, configurable: true, writable: true }
      );
    }
  }

  test('dot mode prints the legend banner and dot progress symbols', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const pass = singlePassingCase();
      const { logs, writes } = await captureOutput(() =>
        driveReporter({
          outputDir: dir,
          cases: [pass],
          events: [{ test: pass, result: makeResult({ status: 'passed', duration: 5 }) }],
          configOptions: { consoleProgress: 'dot' },
        })
      );
      expect(logs.some((line) => line.includes('Legend:'))).toBe(true);
      expect(writes.length).toBeGreaterThan(0);
    } finally {
      rm(dir);
    }
  });

  test('line mode prints the counter progress line without the legend banner', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const pass = singlePassingCase();
      const { logs, writes } = await withStdoutTty(() =>
        captureOutput(() =>
          driveReporter({
            outputDir: dir,
            cases: [pass],
            events: [{ test: pass, result: makeResult({ status: 'passed', duration: 5 }) }],
            configOptions: { consoleProgress: 'line' },
          })
        )
      );
      expect(logs.some((line) => line.includes('Legend:'))).toBe(false);
      expect(writes.some((chunk) => chunk.includes('✅'))).toBe(true);
    } finally {
      rm(dir);
    }
  });

  test('false mode suppresses all progress output', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const pass = singlePassingCase();
      const { logs, writes } = await captureOutput(() =>
        driveReporter({
          outputDir: dir,
          cases: [pass],
          events: [{ test: pass, result: makeResult({ status: 'passed', duration: 5 }) }],
          configOptions: { consoleProgress: false },
        })
      );
      expect(logs.some((line) => line.includes('Legend:'))).toBe(false);
      expect(writes).toHaveLength(0);
    } finally {
      rm(dir);
    }
  });
});

test.describe('errorLog wiring', () => {
  test('writes config errors to the JSONL error log when errorLog is enabled', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    const savedProjectId = process.env.ZEN_PROJECT_ID;
    delete process.env.ZEN_PROJECT_ID;
    const originalExit = process.exit;
    const exitSentinel = new Error('zen-reporter-test-exit');
    let exitCode: number | undefined;
    process.exit = (code?: number): never => {
      exitCode = code;
      throw exitSentinel;
    };
    try {
      const reporter = new ZenReporter({
        outputDir: dir,
        history: { mode: 'remote', serverUrl: 'http://localhost:3000', apiKey: 'k' },
        openAutomatically: 'never',
      });
      const config = {
        projects: [],
        workers: 1,
        configFile: path.join(dir, 'playwright.config.ts'),
      } as unknown as FullConfig;
      expect(() => reporter.onBegin(config, makeRootSuite([]))).toThrow(exitSentinel);
      expect(exitCode).toBe(1);
      const logPath = path.join(dir, 'zen-reports-errors.jsonl');
      expect(fs.existsSync(logPath)).toBe(true);
      const entries = fs
        .readFileSync(logPath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { level: string; stage: string });
      expect(
        entries.some((entry) => entry.level === 'FATAL' && entry.stage === 'Configuration')
      ).toBe(true);
    } finally {
      process.exit = originalExit;
      restoreEnvVar('ZEN_PROJECT_ID', savedProjectId);
      rm(dir);
    }
  });

  test('skips the JSONL error log when errorLog is disabled', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    const savedProjectId = process.env.ZEN_PROJECT_ID;
    delete process.env.ZEN_PROJECT_ID;
    const originalExit = process.exit;
    const exitSentinel = new Error('zen-reporter-test-exit');
    let exitCode: number | undefined;
    process.exit = (code?: number): never => {
      exitCode = code;
      throw exitSentinel;
    };
    try {
      const reporter = new ZenReporter({
        outputDir: dir,
        errorLog: false,
        history: { mode: 'remote', serverUrl: 'http://localhost:3000', apiKey: 'k' },
        openAutomatically: 'never',
      });
      const config = {
        projects: [],
        workers: 1,
        configFile: path.join(dir, 'playwright.config.ts'),
      } as unknown as FullConfig;
      expect(() => reporter.onBegin(config, makeRootSuite([]))).toThrow(exitSentinel);
      expect(exitCode).toBe(1);
      expect(fs.existsSync(path.join(dir, 'zen-reports-errors.jsonl'))).toBe(false);
    } finally {
      process.exit = originalExit;
      restoreEnvVar('ZEN_PROJECT_ID', savedProjectId);
      rm(dir);
    }
  });
});

test.describe('minimalReport wiring', () => {
  /**
   * Builds a single passing test case under a fresh chromium project suite.
   *
   * @returns The constructed test case for driving through the reporter lifecycle.
   */
  function makePassingCase(): TestCase {
    const suite = makeSuite('file', 'tests/minimal.spec.ts', undefined, 'chromium');
    return makeTestCase({
      id: 't-pass',
      title: 'pass',
      parent: suite,
      file: path.join(process.cwd(), 'tests/minimal.spec.ts'),
    });
  }

  test('writes history.db when history is enabled without minimalReport', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const pass = makePassingCase();
      const data = await driveReporter({
        outputDir: dir,
        cases: [pass],
        events: [{ test: pass, result: makeResult({ status: 'passed', duration: 5 }) }],
        // Override the harness history-off defaults so local history is exercised.
        configOptions: { enableHistory: true, history: undefined },
      });

      expect(fs.existsSync(path.join(dir, 'history.db'))).toBe(true);
      expect(data.testRun.minimalReport).toBe(false);
    } finally {
      rm(dir);
    }
  });

  test('suppresses history.db and records the flag under minimalReport', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const pass = makePassingCase();
      const data = await driveReporter({
        outputDir: dir,
        cases: [pass],
        events: [{ test: pass, result: makeResult({ status: 'passed', duration: 5 }) }],
        // History config unset (auto) would write locally; minimalReport must force it off.
        configOptions: { minimalReport: true, history: undefined },
      });

      expect(fs.existsSync(path.join(dir, 'history.db'))).toBe(false);
      // The HTML report is still generated; minimal mode suppresses dashboard analytics, not the report itself.
      expect(fs.existsSync(path.join(dir, 'index.html'))).toBe(true);
      expect(data.testRun.minimalReport).toBe(true);
    } finally {
      rm(dir);
    }
  });
});
