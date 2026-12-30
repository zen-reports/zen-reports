/**
 * Unit tests for ZenVitestReporter configuration resolution.
 *
 * These are passing unit tests (no failing fixtures): they verify that the
 * Vitest reporter resolves options with the shared `zen-runtime` config engine,
 * honoring inline options over a discovered `zen.config.ts` and probing
 * monotonic run numbers.
 */
import { resolveConfig } from '@zen-reports/zen-runtime';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { DatabaseSync } from 'node:sqlite';
import * as path from 'path';
import * as os from 'os';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ZenVitestReporter, type VitestContext } from '../src/lib/reporter.ts';

/**
 * Options for driving a minimal reporter run.
 */
interface DriveOptions {
  /** Output directory for the generated report. */
  outputDir: string;
  /** Raw reporter options passed to the constructor. */
  options?: Record<string, unknown>;
  /** Vitest context passed to `onInit` (vite config file anchor for discovery). */
  viteConfigFile?: string;
  /** Vitest project name exposed via `context.config.name`. */
  vitestConfigName?: string;
}

/**
 * Creates a clean temp directory in `os.tmpdir()` with no Zen config file to
 * use as the discovery anchor. It must live outside `process.cwd()`, otherwise
 * walk-up probes would reach the package root's `zen.config.ts`.
 *
 * @returns The path of the newly created directory.
 */
function cleanAnchorDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'zen-vitest-anchor-'));
}

/**
 * Creates a bare consumer directory with an unfriendly basename and no package.json,
 * so project name derivation falls through to the runner/default fallbacks.
 *
 * @returns The path of the newly created directory.
 */
function bareConsumerDir(): string {
  const tmpBase = path.join(process.cwd(), 'test-results');
  mkdirSync(tmpBase, { recursive: true });
  const dir = path.join(tmpBase, 'zen-vitest-bare-test', 'test');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Creates a SQLite history database preloaded with the given run names.
 *
 * @param dbPath - Absolute path where the database file is created.
 * @param runNames - Run names inserted into the history_runs table.
 * @returns {void}
 */
function createHistoryDb(dbPath: string, runNames: string[]): void {
  const db = new DatabaseSync(dbPath);
  db.exec(
    'CREATE TABLE history_runs (run_id TEXT PRIMARY KEY, run_name TEXT NOT NULL, started_at TEXT NOT NULL);'
  );
  const insert = db.prepare(
    'INSERT INTO history_runs (run_id, run_name, started_at) VALUES (?, ?, ?);'
  );
  runNames.forEach((name, index) => {
    insert.run(`run-${index + 1}`, name, new Date(Date.now() + index * 1000).toISOString());
  });
  db.close();
}

/**
 * Drives a reporter through `onInit` and a single passing case, returning the
 * resolved `testRun` metadata embedded into the generated `index.html`.
 *
 * @param options - Constructor options, context and output directory.
 * @returns The parsed `testRun` metadata.
 */
async function driveReporter(options: DriveOptions) {
  const reporter = new ZenVitestReporter({
    outputDir: options.outputDir,
    ...(options.options ?? {}),
  });
  reporter.onInit(
    options.viteConfigFile
      ? {
          viteConfig: { configFile: options.viteConfigFile },
          ...(options.vitestConfigName ? { config: { name: options.vitestConfigName } } : {}),
        }
      : undefined
  );
  reporter.onTestCaseResult({
    name: 'config case',
    module: { moduleId: 'tests/config.test.ts' },
    diagnostic: () => ({ duration: 5, retryCount: 0 }),
    result: () => ({ state: 'passed' }),
  });
  await reporter.onTestRunEnd();

  const html = readFileSync(path.join(options.outputDir, 'index.html'), 'utf8');
  const match = html.match(
    /<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!match) {
    throw new Error('report-data script should be embedded in index.html');
  }
  return JSON.parse(match[1] as string).testRun;
}

let outputDir: string;

beforeAll(() => {
  const tmpBase = path.join(process.cwd(), 'test-results');
  mkdirSync(tmpBase, { recursive: true });
  outputDir = mkdtempSync(path.join(tmpBase, 'zen-reporter-vitest-config-'));
});

afterAll(() => {
  rmSync(outputDir, { recursive: true, force: true });
  rmSync(path.join(process.cwd(), 'test-results', 'zen-vitest-bare-test'), {
    recursive: true,
    force: true,
  });
});

describe('ZenVitestReporter config resolution', { tags: ['config'] }, () => {
  it('resolves defaults when no options or config file are provided', async () => {
    const prevCwd = process.cwd();
    const bareDir = bareConsumerDir();
    process.chdir(bareDir);
    try {
      const run = await driveReporter({
        outputDir: path.join(bareDir, 'default-report'),
        viteConfigFile: path.join(cleanAnchorDir(), 'vitest.config.ts'),
      });
      expect(run.projectName).toBe('Test Automation Project');
      expect(run.testRunName).toBe('Test Run #1');
      expect(run.enableHistory).toBe('auto');
    } finally {
      process.chdir(prevCwd);
    }
  });

  it('resolves the openAutomatically option to its three allowed modes', () => {
    const anchor = cleanAnchorDir();
    try {
      expect(resolveConfig(undefined, process.cwd(), anchor).openAutomatically).toBe('never');
      expect(
        resolveConfig({ openAutomatically: 'always' }, process.cwd(), anchor).openAutomatically
      ).toBe('always');
      expect(
        resolveConfig({ openAutomatically: 'on-failure-only' }, process.cwd(), anchor)
          .openAutomatically
      ).toBe('on-failure-only');
    } finally {
      rmSync(anchor, { recursive: true, force: true });
    }
  });

  it('resolves inline options passed in the reporter configuration', async () => {
    const run = await driveReporter({
      outputDir: path.join(outputDir, 'inline'),
      options: { projectName: 'Inline Project', testRunName: 'Inline Run #7' },
    });
    expect(run.projectName).toBe('Inline Project');
    expect(run.testRunName).toBe('Inline Run #7');
  });

  it('discovers zen.config.ts next to vitest.config.ts and lets inline options win', async () => {
    const tmpBase = path.join(process.cwd(), 'test-results');
    mkdirSync(tmpBase, { recursive: true });
    const configDir = mkdtempSync(path.join(tmpBase, 'zen-vitest-config-'));
    writeFileSync(
      path.join(configDir, 'zen.config.ts'),
      `export default {
  projectName: 'File Project',
  testRunName: 'File Run #{N}',
  theme: 'Oasis',
  darkMode: 'dark',
};\n`
    );
    const run = await driveReporter({
      outputDir: path.join(configDir, 'out'),
      options: { projectName: 'Inline Wins' },
      viteConfigFile: path.join(configDir, 'vitest.config.ts'),
    });
    expect(run.projectName).toBe('Inline Wins');
    expect(run.testRunName).toBe('File Run #1');
    rmSync(configDir, { recursive: true, force: true });
  });

  it('loads an explicit config file via ZEN_CONFIG_FILE and skips discovery', async () => {
    const tmpBase = path.join(process.cwd(), 'test-results');
    mkdirSync(tmpBase, { recursive: true });
    const configDir = mkdtempSync(path.join(tmpBase, 'zen-vitest-explicit-'));
    writeFileSync(
      path.join(configDir, 'zen.config.ts'),
      `export default { projectName: 'Discovered Project' };\n`
    );
    const explicitPath = path.join(configDir, 'zen.prod.ts');
    writeFileSync(
      explicitPath,
      `export default { projectName: 'Explicit Project', theme: 'Oasis' };\n`
    );

    const prev = process.env.ZEN_CONFIG_FILE;
    process.env.ZEN_CONFIG_FILE = explicitPath;
    try {
      const run = await driveReporter({
        outputDir: path.join(configDir, 'out'),
        viteConfigFile: path.join(configDir, 'vitest.config.ts'),
      });
      expect(run.projectName).toBe('Explicit Project');
    } finally {
      if (prev === undefined) {
        delete process.env.ZEN_CONFIG_FILE;
      } else {
        process.env.ZEN_CONFIG_FILE = prev;
      }
      rmSync(configDir, { recursive: true, force: true });
    }
  });

  it('supports multiple presets in a single zen.config.ts selected via env var', async () => {
    const tmpBase = path.join(process.cwd(), 'test-results');
    mkdirSync(tmpBase, { recursive: true });
    const configDir = mkdtempSync(path.join(tmpBase, 'zen-vitest-presets-'));
    writeFileSync(
      path.join(configDir, 'zen.config.ts'),
      `const base = { projectName: 'Base Project', theme: 'Bamboo' };
const presets = {
  default: base,
  custom: { ...base, projectName: 'Custom Preset', theme: 'Oasis' },
};
const mode = process.env.ZEN_MODE ?? 'default';
export default presets[mode];\n`
    );

    const prev = process.env.ZEN_MODE;
    process.env.ZEN_MODE = 'custom';
    try {
      const run = await driveReporter({
        outputDir: path.join(configDir, 'out'),
        viteConfigFile: path.join(configDir, 'vitest.config.ts'),
      });
      expect(run.projectName).toBe('Custom Preset');
    } finally {
      if (prev === undefined) {
        delete process.env.ZEN_MODE;
      } else {
        process.env.ZEN_MODE = prev;
      }
      rmSync(configDir, { recursive: true, force: true });
    }
  });

  it('keeps the zen.config.ts project name over the Vitest project name fallback', async () => {
    const tmpBase = path.join(process.cwd(), 'test-results');
    mkdirSync(tmpBase, { recursive: true });
    const configDir = mkdtempSync(path.join(tmpBase, 'zen-vitest-fallback-'));
    writeFileSync(
      path.join(configDir, 'zen.config.ts'),
      `export default { projectName: 'File Project' };\n`
    );
    const run = await driveReporter({
      outputDir: path.join(configDir, 'out'),
      viteConfigFile: path.join(configDir, 'vitest.config.ts'),
      vitestConfigName: 'Unit',
    });
    expect(run.projectName).toBe('File Project');
    rmSync(configDir, { recursive: true, force: true });
  });

  it('uses the Vitest project name when nothing is configured and derivation fails', async () => {
    const prevCwd = process.cwd();
    const bareDir = bareConsumerDir();
    process.chdir(bareDir);
    try {
      const dir = path.join(bareDir, 'vt-name');
      const run = await driveReporter({
        outputDir: dir,
        viteConfigFile: path.join(cleanAnchorDir(), 'vitest.config.ts'),
        vitestConfigName: 'Unit Project',
      });
      expect(run.projectName).toBe('Unit Project');
    } finally {
      process.chdir(prevCwd);
    }
  });

  it('warns on unknown configuration keys with a Levenshtein suggestion', async () => {
    const dir = path.join(outputDir, 'warn');
    const run = await driveReporter({
      outputDir: dir,
      options: { testRunName: 'Warn Run #1', tme: 'x' },
    });
    // Unknown keys must not break resolution; the warning carries the suggestion.
    expect(run.testRunName).toBe('Warn Run #1');
    expect(run.configWarnings).toContain('Unknown configuration key "tme". Did you mean "theme"?');
  });

  it('generates standalone summary.json and summary.html when singleSummaryFile is enabled', async () => {
    const dir = path.join(outputDir, 'summary');
    await driveReporter({
      outputDir: dir,
      options: { singleSummaryFile: true, testRunName: 'Summary Run #1' },
    });
    expect(existsSync(path.join(dir, 'summary.json'))).toBe(true);
    expect(existsSync(path.join(dir, 'summary.html'))).toBe(true);
    const summaryJson = JSON.parse(readFileSync(path.join(dir, 'summary.json'), 'utf8')) as {
      testRun: { summary: { total: number }; suites: { cases: Record<string, unknown>[] }[] };
    };
    expect(summaryJson.testRun.summary.total).toBe(1);
    expect(summaryJson.testRun.suites[0].cases[0].status).toBe('passed');
    const html = readFileSync(path.join(dir, 'summary.html'), 'utf8');
    expect(html).toContain('window.__ZEN_SUMMARY_ONLY__ = true');
    expect(html).toContain('Summary Run #1');
  });

  it('skips summary files when singleSummaryFile is not enabled', async () => {
    const dir = path.join(outputDir, 'no-summary');
    await driveReporter({
      outputDir: dir,
      options: { testRunName: 'No Summary Run #1' },
      viteConfigFile: path.join(cleanAnchorDir(), 'vitest.config.ts'),
    });
    expect(existsSync(path.join(dir, 'summary.json'))).toBe(false);
    expect(existsSync(path.join(dir, 'summary.html'))).toBe(false);
  });

  it('probes monotonic run numbers from an existing history database', async () => {
    const dir = path.join(outputDir, 'probe');
    // No history db present -> run number resolves to the first number.
    expect(existsSync(path.join(dir, 'history.db'))).toBe(false);
    const run = await driveReporter({
      outputDir: dir,
      options: { testRunName: 'Probe #{N}' },
    });
    expect(run.testRunName).toBe('Probe #1');
  });

  it('continues the run-number sequence from an existing history database', async () => {
    const dir = path.join(outputDir, 'probe-db');
    mkdirSync(dir, { recursive: true });
    createHistoryDb(path.join(dir, 'history.db'), [
      'Execution #1',
      'Execution #2',
      'Execution #3',
      'Execution #4',
    ]);
    // history: false keeps the write off (the minimal fixture schema is
    // probe-only); resolveRunNumber still reads the seeded database.
    const run = await driveReporter({
      outputDir: dir,
      options: { testRunName: 'Execution #{N}', history: false },
    });
    expect(run.testRunName).toBe('Execution #5');
  });

  it('stays strictly monotonic when only a high-numbered run remains in history', async () => {
    const dir = path.join(outputDir, 'probe-monotonic');
    mkdirSync(dir, { recursive: true });
    // Simulates a pruned history where only a high-numbered run remains.
    createHistoryDb(path.join(dir, 'history.db'), ['Execution #135']);
    // history: false keeps the write off (the minimal fixture schema is
    // probe-only); resolveRunNumber still reads the seeded database.
    const run = await driveReporter({
      outputDir: dir,
      options: { testRunName: 'Execution #{N}', history: false },
    });
    expect(run.testRunName).toBe('Execution #136');
  });
});

describe('zen.config.ts discovery edge cases', { tags: ['config'] }, () => {
  it('throws a clear error when zen.config.ts is malformed', () => {
    const configDir = cleanAnchorDir();
    writeFileSync(path.join(configDir, 'zen.config.ts'), 'export default {');

    try {
      expect(() => resolveConfig(undefined, process.cwd(), configDir)).toThrow(/zen\.config\.ts/);
    } finally {
      rmSync(configDir, { recursive: true, force: true });
    }
  });

  it('throws when zen.config.ts is not a plain object', () => {
    const configDir = cleanAnchorDir();
    writeFileSync(path.join(configDir, 'zen.config.ts'), 'export default [1, 2, 3];\n');

    try {
      expect(() => resolveConfig(undefined, process.cwd(), configDir)).toThrow(/plain object/);
    } finally {
      rmSync(configDir, { recursive: true, force: true });
    }
  });
});

describe('ZenVitestReporter report artifacts', { tags: ['config'] }, () => {
  it('writes report.json with full TestRun metadata', async () => {
    const dir = path.join(outputDir, 'meta');
    await driveReporter({
      outputDir: dir,
      options: {
        theme: 'Oasis',
        darkMode: 'dark',
        singleSummaryFile: true,
        openAutomatically: 'never',
        testRunName: 'Meta Run #1',
      },
    });
    const reportJson = JSON.parse(readFileSync(path.join(dir, 'report.json'), 'utf8')) as {
      testRun: Record<string, unknown>;
    };
    expect(reportJson.testRun.theme).toBe('Oasis');
    expect(reportJson.testRun.isCustomTheme).toBe(true);
    expect(reportJson.testRun.darkMode).toBe('dark');
    expect(reportJson.testRun.isCustomDarkMode).toBe(true);
    expect(reportJson.testRun.singleSummaryFile).toBe(true);
    expect(reportJson.testRun.openAutomatically).toBe('never');
  });

  it('writes .zen-config.json metadata to the output directory', async () => {
    const dir = path.join(outputDir, 'meta-config');
    await driveReporter({ outputDir: dir, options: { testRunName: 'Meta Config Run #1' } });
    const meta = JSON.parse(readFileSync(path.join(dir, '.zen-config.json'), 'utf8')) as {
      outputDir: string;
      history: { mode: string };
    };
    expect(meta.outputDir).toBe(path.relative(process.cwd(), dir));
    expect(meta.history.mode).toBe('local');
  });

  it('maps timeout failures to timedOut status and summary counts', async () => {
    const dir = path.join(outputDir, 'timeout');
    const reporter = new ZenVitestReporter({ outputDir: dir, testRunName: 'Timeout Run #1' });
    reporter.onInit();
    reporter.onTestCaseResult({
      name: 'slow test',
      id: 't1',
      module: { moduleId: 'tests/timeout.test.ts' },
      diagnostic: () => ({ duration: 5000, retryCount: 0 }),
      result: () => ({
        state: 'failed',
        errors: [{ name: 'Error', message: 'Test timeout of 5000ms exceeded' }],
      }),
    });
    await reporter.onTestRunEnd();
    const reportJson = JSON.parse(readFileSync(path.join(dir, 'report.json'), 'utf8')) as {
      testRun: {
        summary: { timedOut: number; failed: number };
        suites: { cases: { status: string }[] }[];
      };
    };
    expect(reportJson.testRun.summary.timedOut).toBe(1);
    expect(reportJson.testRun.summary.failed).toBe(0);
    expect(reportJson.testRun.suites[0].cases[0].status).toBe('timedOut');
  });

  it('maps aborted failures to interrupted status and summary counts', async () => {
    const dir = path.join(outputDir, 'interrupted');
    const reporter = new ZenVitestReporter({ outputDir: dir, testRunName: 'Interrupted Run #1' });
    reporter.onInit();
    reporter.onTestCaseResult({
      name: 'aborted test',
      id: 't2',
      module: { moduleId: 'tests/interrupted.test.ts' },
      diagnostic: () => ({ duration: 120, retryCount: 0 }),
      result: () => ({
        state: 'failed',
        errors: [{ name: 'AbortError', message: 'The operation was aborted' }],
      }),
    });
    await reporter.onTestRunEnd();
    const reportJson = JSON.parse(readFileSync(path.join(dir, 'report.json'), 'utf8')) as {
      testRun: {
        summary: { interrupted: number; failed: number };
        suites: { cases: { status: string }[] }[];
      };
    };
    expect(reportJson.testRun.summary.interrupted).toBe(1);
    expect(reportJson.testRun.summary.failed).toBe(0);
    expect(reportJson.testRun.suites[0].cases[0].status).toBe('interrupted');
  });

  it('throws on init when remote history mode lacks an explicit projectId', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zen-vitest-init-'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reporter = new ZenVitestReporter({
        outputDir: path.join(outputDir, 'remote-no-project-id'),
        history: { mode: 'remote', serverUrl: 'https://zen.example.com', apiKey: 'k' },
      });
      // Point the config anchor at a temp directory without a Zen config file
      // so discovery never falls back to the package's own zen.config.ts via cwd.
      const vitestStub: VitestContext = {
        viteConfig: { configFile: path.join(dir, 'vitest.config.ts') },
      };
      expect(() => reporter.onInit(vitestStub)).toThrow(/invalid configuration/);
      // The detailed remediation text is printed to stderr, not repeated in the throw.
      expect(
        errorSpy.mock.calls.some(([line]) => String(line).includes('explicit project id'))
      ).toBe(true);
    } finally {
      errorSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('ZenVitestReporter consoleProgress wiring', () => {
  /**
   * Drives a minimal reporter run with console.log and stdout writes captured.
   * @param outputDir - Report output directory for the driven run.
   * @param reporterOptions - Extra options passed to the reporter constructor.
   * @returns The captured log lines and stdout write chunks.
   */
  async function driveWithCapturedOutput(
    outputDir: string,
    reporterOptions: Record<string, unknown>
  ): Promise<{ logs: string[]; writes: string[] }> {
    const anchor = cleanAnchorDir();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const reporter = new ZenVitestReporter({ outputDir, ...reporterOptions });
      reporter.onInit({ viteConfig: { configFile: path.join(anchor, 'vitest.config.ts') } });
      reporter.onTestCaseResult({
        name: 'progress case',
        module: { moduleId: 'tests/progress.test.ts' },
        diagnostic: () => ({ duration: 5, retryCount: 0 }),
        result: () => ({ state: 'passed' }),
      });
      await reporter.onTestRunEnd();
      return {
        logs: logSpy.mock.calls.map((call) => String(call[0])),
        writes: writeSpy.mock.calls.map((call) => String(call[0])),
      };
    } finally {
      logSpy.mockRestore();
      writeSpy.mockRestore();
      rmSync(anchor, { recursive: true, force: true });
    }
  }

  it('dot mode prints the legend banner and dot progress output', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zen-vitest-progress-dot-'));
    try {
      const { logs, writes } = await driveWithCapturedOutput(path.join(dir, 'report'), {
        consoleProgress: 'dot',
      });
      expect(logs.some((line) => line.includes('Legend:'))).toBe(true);
      expect(writes.length).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('line mode prints the counter progress line without the legend banner', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zen-vitest-progress-line-'));
    const ttyDescriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
    Object.defineProperty(process.stdout, 'isTTY', {
      value: true,
      configurable: true,
      writable: true,
    });
    try {
      const { logs, writes } = await driveWithCapturedOutput(path.join(dir, 'report'), {
        consoleProgress: 'line',
      });
      expect(logs.some((line) => line.includes('Legend:'))).toBe(false);
      expect(writes.some((chunk) => chunk.includes('✅'))).toBe(true);
    } finally {
      Object.defineProperty(
        process.stdout,
        'isTTY',
        ttyDescriptor ?? { value: undefined, configurable: true, writable: true }
      );
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('false mode suppresses all progress output', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zen-vitest-progress-false-'));
    try {
      const { logs, writes } = await driveWithCapturedOutput(path.join(dir, 'report'), {
        consoleProgress: false,
      });
      expect(logs.some((line) => line.includes('Legend:'))).toBe(false);
      expect(writes).toHaveLength(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('ZenVitestReporter errorLog wiring', () => {
  it('writes config errors to the JSONL error log when errorLog is enabled', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const anchor = cleanAnchorDir();
    const outDir = path.join(outputDir, 'errorlog-on');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reporter = new ZenVitestReporter({
        outputDir: outDir,
        history: { mode: 'remote', serverUrl: 'https://zen.example.com', apiKey: 'k' },
      });
      expect(() =>
        reporter.onInit({ viteConfig: { configFile: path.join(anchor, 'vitest.config.ts') } })
      ).toThrow(/invalid configuration/);
      const logPath = path.join(outDir, 'zen-reports-errors.jsonl');
      expect(existsSync(logPath)).toBe(true);
      const entries = readFileSync(logPath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { level: string; stage: string });
      expect(
        entries.some((entry) => entry.level === 'FATAL' && entry.stage === 'Configuration')
      ).toBe(true);
    } finally {
      errorSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(anchor, { recursive: true, force: true });
    }
  });

  it('skips the JSONL error log when errorLog is disabled', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const anchor = cleanAnchorDir();
    const outDir = path.join(outputDir, 'errorlog-off');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reporter = new ZenVitestReporter({
        outputDir: outDir,
        errorLog: false,
        history: { mode: 'remote', serverUrl: 'https://zen.example.com', apiKey: 'k' },
      });
      expect(() =>
        reporter.onInit({ viteConfig: { configFile: path.join(anchor, 'vitest.config.ts') } })
      ).toThrow(/invalid configuration/);
      expect(existsSync(path.join(outDir, 'zen-reports-errors.jsonl'))).toBe(false);
    } finally {
      errorSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(anchor, { recursive: true, force: true });
    }
  });
});
