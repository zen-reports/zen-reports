import { afterAll, expect, test, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteHistoryStore } from '../src/history/sqlite/SqliteHistoryStore.js';
import { loadZenConfig } from '../src/config/loadZenConfig.js';
import { deriveProjectName } from '../src/config/projectName.js';
import { resolveConfig } from '../src/config/resolveConfig.js';
import { resolveRunNumber } from '../src/config/runNumber.js';
import type { ResultSummary, TestCase } from '@zen-reports/zen-core';

const tempDirs: string[] = [];

/**
 * Creates a unique temporary directory, registered for cleanup in afterAll.
 * @param prefix - Prefix appended to the generated temporary directory name
 * @returns {string} The path of the newly created temporary directory
 */
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Saves a run with the given name into a fresh SQLite history database.
 * @param dbPath - Absolute path to the history database.
 * @param testRunName - Run name embedded in the history record.
 * @param startTime - ISO start time of the run.
 * @returns {Promise<void>} Resolves when the run is saved.
 */
async function seedRun(dbPath: string, testRunName: string, startTime: string): Promise<void> {
  const summary: ResultSummary = {
    total: 1,
    passed: 1,
    failed: 0,
    skipped: 0,
    timedOut: 0,
    startTime,
    endTime: '2026-12-01T10:01:00.000Z',
    duration: 60000,
    numberOfProjects: 1,
    workers: 2,
  };
  const testCases: TestCase[] = [
    {
      title: 'seeded case',
      parent: 'SeedSuite',
      project: 'chromium',
      fileName: 'seed.spec.ts',
      status: 'passed',
      duration: 10,
      attempts: 1,
      describePath: ['SeedSuite'],
    },
  ];
  const store = new SqliteHistoryStore({ dbPath, autoMigrate: false });
  try {
    await store.saveRun({
      startTime,
      testRunName,
      rawTestRunName: 'Seed Run #{N}',
      executorName: 'seed',
      executorEmail: 'seed@example.com',
      projectId: 'seed',
      projectName: 'seed',
      outputDir: path.dirname(dbPath),
      summary,
      endedAt: '2026-12-01T10:01:00.000Z',
      testCases,
    });
  } finally {
    await store.close();
  }
}

/**
 * Creates a temporary directory with a fixed basename for derivation tests.
 * @param name - Directory basename to create under the OS temp directory
 * @returns {string} The path of the created directory
 */
function makeNamedTempDir(name: string): string {
  const dir = path.join(os.tmpdir(), `zen-resolve-test`, name);
  fs.mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

test.describe('deriveProjectName', () => {
  test('returns a friendly package.json name as-is', () => {
    const dir = makeNamedTempDir('friendly-pkg');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'acme-store' }));
    expect(deriveProjectName(dir)).toBe('acme-store');
  });

  test('falls back to the directory basename for a scoped package name', () => {
    const dir = makeNamedTempDir('scoped-pkg');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@acme/store' }));
    expect(deriveProjectName(dir)).toBe('scoped-pkg');
  });

  test('falls back to the directory basename for a placeholder package name', () => {
    const dir = makeNamedTempDir('placeholder-pkg');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'test' }));
    expect(deriveProjectName(dir)).toBe('placeholder-pkg');
  });

  test('returns undefined when both the package name and directory name are unusable', () => {
    const dir = makeNamedTempDir('test');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'untitled' }));
    expect(deriveProjectName(dir)).toBeUndefined();
  });

  test('returns undefined for a version-like package name and unusable directory name', () => {
    const dir = makeNamedTempDir('test');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '1.0.0' }));
    expect(deriveProjectName(dir)).toBeUndefined();
  });

  test('falls back to the directory basename when no package.json exists', () => {
    const dir = makeNamedTempDir('no-pkg');
    expect(deriveProjectName(dir)).toBe('no-pkg');
  });
});

test.describe('resolveConfig projectName derivation', () => {
  test('derives the project name from the consumer package.json when unset', () => {
    const dir = makeNamedTempDir('derived-pkg');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'acme-store' }));
    const config = resolveConfig(undefined, dir);
    expect(config.projectName).toBe('acme-store');
    expect(config.configWarnings).toContain(
      'Info: Derived project name "acme-store" from the consumer project (set projectName to override).'
    );
  });

  test('keeps the built-in default when nothing usable can be derived', () => {
    const dir = makeNamedTempDir('test');
    const config = resolveConfig(undefined, dir);
    expect(config.projectName).toBe('Test Automation Project');
    expect(config.configWarnings).toBeUndefined();
  });

  test('lets an explicit projectName win over the derived name without an info notice', () => {
    const dir = makeNamedTempDir('explicit-pkg');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'acme-store' }));
    const config = resolveConfig({ projectName: 'Explicit Project' }, dir);
    expect(config.projectName).toBe('Explicit Project');
    expect(config.configWarnings).toBeUndefined();
  });

  test('uses the built-in default for an invalid explicit projectName even when a derived name exists', () => {
    const dir = makeNamedTempDir('invalid-pkg');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'acme-store' }));
    const config = resolveConfig({ projectName: '  ' }, dir);
    expect(config.projectName).toBe('Test Automation Project');
    expect(config.configWarnings).toContain(
      'Invalid projectName "  ". Falling back to default "Test Automation Project".'
    );
  });
});

test.describe('resolveConfig outputDir confinement', () => {
  const cwd = process.cwd();

  test('uses default zen-report when no outputDir is configured', () => {
    const cfg = resolveConfig(undefined, cwd);
    expect(cfg.outputDir).toBe('zen-report');
  });

  test('accepts a relative path inside cwd', () => {
    const cfg = resolveConfig({ outputDir: 'custom-reports' }, cwd);
    expect(cfg.outputDir).toBe('custom-reports');
    expect(cfg.isCustomOutputDir).toBe(true);
  });

  test('rejects an absolute path outside cwd and falls back to default', () => {
    const tmpDir = os.tmpdir();
    const cfg = resolveConfig({ outputDir: tmpDir }, cwd);
    expect(cfg.outputDir).toBe('zen-report');
    expect(cfg.configWarnings?.some((w) => w.includes('outside the project root'))).toBe(true);
  });

  test('rejects ../ escape and falls back to default', () => {
    const cfg = resolveConfig({ outputDir: '../escape' }, cwd);
    expect(cfg.outputDir).toBe('zen-report');
    expect(cfg.configWarnings?.some((w) => w.includes('outside the project root'))).toBe(true);
  });

  test('accepts a nested relative path inside cwd', () => {
    const cfg = resolveConfig({ outputDir: 'a/b/c' }, cwd);
    expect(cfg.outputDir).toBe('a/b/c');
  });
});

test.describe('resolveRunNumber', () => {
  test('returns 1 for a fresh output directory', () => {
    const outputDir = makeTempDir('run-number-out-');
    expect(resolveRunNumber(outputDir, outputDir)).toBe(1);
  });

  test('returns max existing run number plus one from the SQLite database', async () => {
    const outputDir = makeTempDir('run-number-out-');
    const dbPath = path.join(outputDir, 'history.db');
    await seedRun(dbPath, 'Unit Tests Run #5', '2026-11-01T10:00:00.000Z');
    await seedRun(dbPath, 'Unit Tests Run #12', '2026-11-02T10:00:00.000Z');

    expect(resolveRunNumber(outputDir, outputDir)).toBe(13);
  });

  test('falls back to the history.json export when no database exists', () => {
    const outputDir = makeTempDir('run-number-out-');
    fs.writeFileSync(
      path.join(outputDir, 'history.json'),
      JSON.stringify({
        generated_at: '2026-12-01T10:00:00.000Z',
        runs: [
          { run_id: 'a', run_name: 'Unit Tests Run #3' },
          { run_id: 'b', run_name: 'Unit Tests Run #7' },
        ],
      })
    );

    expect(resolveRunNumber(outputDir, outputDir)).toBe(8);
  });
});
test.describe('resolveConfig testEnvironment resolution', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('defaults to "Not configured" when neither env var nor option is set', () => {
    const cfg = resolveConfig(undefined, process.cwd());
    expect(cfg.testEnvironment).toBe('Not configured');
    expect((cfg.configWarnings ?? []).filter((w) => w.includes('testEnvironment'))).toEqual([]);
  });

  test('uses the testEnvironment option when no env var is set', () => {
    const cfg = resolveConfig({ testEnvironment: 'staging' }, process.cwd());
    expect(cfg.testEnvironment).toBe('staging');
  });

  test('trims whitespace around the option value', () => {
    const cfg = resolveConfig({ testEnvironment: '  staging  ' }, process.cwd());
    expect(cfg.testEnvironment).toBe('staging');
  });

  test('uses ZEN_REPORT_ENV when no option is set', () => {
    vi.stubEnv('ZEN_REPORT_ENV', 'prod');
    const cfg = resolveConfig(undefined, process.cwd());
    expect(cfg.testEnvironment).toBe('prod');
  });

  test('gives ZEN_REPORT_ENV precedence over the option', () => {
    vi.stubEnv('ZEN_REPORT_ENV', 'prod');
    const cfg = resolveConfig({ testEnvironment: 'staging' }, process.cwd());
    expect(cfg.testEnvironment).toBe('prod');
  });

  test('falls back to the option when ZEN_REPORT_ENV is blank', () => {
    vi.stubEnv('ZEN_REPORT_ENV', '   ');
    const cfg = resolveConfig({ testEnvironment: 'staging' }, process.cwd());
    expect(cfg.testEnvironment).toBe('staging');
  });

  test('trims whitespace around the env var value', () => {
    vi.stubEnv('ZEN_REPORT_ENV', '  prod  ');
    const cfg = resolveConfig(undefined, process.cwd());
    expect(cfg.testEnvironment).toBe('prod');
  });

  test('warns and falls back to the default for an empty-string option', () => {
    const cfg = resolveConfig({ testEnvironment: '' }, process.cwd());
    expect(cfg.testEnvironment).toBe('Not configured');
    expect(cfg.configWarnings ?? []).toContain(
      'Invalid testEnvironment "" (expected non-empty string). Falling back to default.'
    );
  });

  test('warns and falls back to the default for a non-string option', () => {
    const cfg = resolveConfig({ testEnvironment: 42 }, process.cwd());
    expect(cfg.testEnvironment).toBe('Not configured');
    expect(cfg.configWarnings ?? []).toContain(
      'Invalid testEnvironment "42" (expected non-empty string). Falling back to default.'
    );
  });
});

test.describe('resolveConfig remote history validation', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('reports a config error when remote mode has no apiKey in config or environment', () => {
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    const cfg = resolveConfig(
      { history: { mode: 'remote', serverUrl: 'https://zen.example.com', projectId: 'p' } },
      process.cwd()
    );
    expect(cfg.configErrors ?? []).toContain(
      'Remote history mode requires an API key: set "history.apiKey" in your config or the ZEN_SERVER_API_KEY environment variable; ingestion requests are rejected by the server without one.'
    );
  });

  test('does not report a config error when apiKey is set in the config', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const cfg = resolveConfig(
      {
        history: {
          mode: 'remote',
          serverUrl: 'https://zen.example.com',
          apiKey: 'key-123',
          projectId: 'my-proj',
        },
      },
      process.cwd()
    );
    expect(cfg.configErrors).toBeUndefined();
  });

  test('does not report a config error when ZEN_SERVER_API_KEY is set', () => {
    vi.stubEnv('ZEN_SERVER_API_KEY', 'env-key');
    vi.stubEnv('ZEN_PROJECT_ID', 'p');
    const cfg = resolveConfig(
      { history: { mode: 'remote', serverUrl: 'https://zen.example.com' } },
      process.cwd()
    );
    expect(cfg.configErrors).toBeUndefined();
  });

  test('accepts ZEN_SERVER_URL from the environment when the config omits serverUrl', () => {
    vi.stubEnv('ZEN_SERVER_URL', 'https://zen.example.com');
    const cfg = resolveConfig({ history: { mode: 'remote' } }, process.cwd());
    expect(cfg.history).toBeDefined();
    expect((cfg.configWarnings ?? []).some((w) => w.includes('missing or empty "serverUrl"'))).toBe(
      false
    );
  });

  test('reports a config error for remote history mode without an explicit projectId', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const withoutId = resolveConfig(
      { history: { mode: 'remote', serverUrl: 'https://zen.example.com', apiKey: 'k' } },
      process.cwd()
    );
    expect(
      (withoutId.configErrors ?? []).some((w) =>
        w.includes('Remote history mode requires an explicit project id')
      )
    ).toBe(true);

    const withId = resolveConfig(
      {
        history: {
          mode: 'remote',
          serverUrl: 'https://zen.example.com',
          apiKey: 'k',
          projectId: 'my-proj',
        },
      },
      process.cwd()
    );
    expect(withId.configErrors).toBeUndefined();
  });

  test('does not report config errors when minimalReport disables history ingestion', () => {
    vi.stubEnv('ZEN_SERVER_API_KEY', '');
    const cfg = resolveConfig(
      {
        minimalReport: true,
        history: { mode: 'remote', serverUrl: 'https://zen.example.com', projectId: 'p' },
      },
      process.cwd()
    );
    expect(cfg.enableHistory).toBe(false);
    expect(cfg.configErrors).toBeUndefined();
  });
});

test.describe('resolveConfig local history projectId advisory', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('advises setting a project id for local history mode without one', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const cfg = resolveConfig({ history: { mode: 'local' } }, process.cwd());
    expect(
      (cfg.configWarnings ?? []).some((w) =>
        w.includes('A deterministic project id will be derived from the project name')
      )
    ).toBe(true);
  });

  test('does not advise when history.projectId is configured', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const cfg = resolveConfig({ history: { mode: 'local', projectId: 'zen-core' } }, process.cwd());
    expect(
      (cfg.configWarnings ?? []).some((w) =>
        w.includes('A deterministic project id will be derived from the project name')
      )
    ).toBe(false);
  });

  test('does not advise when ZEN_PROJECT_ID is set in the environment', () => {
    vi.stubEnv('ZEN_PROJECT_ID', 'env-project');
    const cfg = resolveConfig({ history: { mode: 'local' } }, process.cwd());
    expect(
      (cfg.configWarnings ?? []).some((w) =>
        w.includes('A deterministic project id will be derived from the project name')
      )
    ).toBe(false);
  });

  test('advises for history: true without a project id', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const cfg = resolveConfig({ history: true }, process.cwd());
    expect(
      (cfg.configWarnings ?? []).some((w) =>
        w.includes('A deterministic project id will be derived from the project name')
      )
    ).toBe(true);
  });

  test('does not advise when history is disabled', () => {
    vi.stubEnv('ZEN_PROJECT_ID', '');
    const cfg = resolveConfig({ history: false }, process.cwd());
    expect(
      (cfg.configWarnings ?? []).some((w) =>
        w.includes('A deterministic project id will be derived from the project name')
      )
    ).toBe(false);
  });
});

test.describe('loadZenConfig discovery', () => {
  test('loads a TypeScript config default export', () => {
    const dir = makeTempDir('zen-config-ts');
    fs.writeFileSync(
      path.join(dir, 'zen.config.ts'),
      `export default { projectName: 'TS Config Project', testEnvironment: 'staging' };\n`
    );
    const config = loadZenConfig(dir, dir);
    expect(config).toEqual({ projectName: 'TS Config Project', testEnvironment: 'staging' });
  });

  test('reads process.env values from a JavaScript config', () => {
    const dir = makeTempDir('zen-config-env');
    fs.writeFileSync(
      path.join(dir, 'zen.config.js'),
      `export default { projectName: process.env.ZEN_TEST_PROJECT_NAME };\n`
    );
    vi.stubEnv('ZEN_TEST_PROJECT_NAME', 'Env Config Project');
    const config = loadZenConfig(dir, dir);
    expect(config).toEqual({ projectName: 'Env Config Project' });
    vi.unstubAllEnvs();
  });

  test('loads CommonJS syntax from a zen.config.js file', () => {
    const dir = makeTempDir('zen-config-js-cjs');
    fs.writeFileSync(
      path.join(dir, 'zen.config.js'),
      `module.exports = { projectName: 'CJS Config Project' };\n`
    );
    const config = loadZenConfig(dir, dir);
    expect(config).toEqual({ projectName: 'CJS Config Project' });
  });

  test('prefers zen.config.ts over zen.config.js in the same directory', () => {
    const dir = makeTempDir('zen-config-precedence');
    fs.writeFileSync(
      path.join(dir, 'zen.config.ts'),
      `export default { projectName: 'From TS' };\n`
    );
    fs.writeFileSync(
      path.join(dir, 'zen.config.js'),
      `export default { projectName: 'From JS' };\n`
    );
    const config = loadZenConfig(dir, dir);
    expect(config).toEqual({ projectName: 'From TS' });
  });

  test('walks up parent directories towards cwd', () => {
    const root = makeTempDir('zen-config-walkup');
    const nested = path.join(root, 'packages', 'app');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(
      path.join(root, 'zen.config.ts'),
      `export default { projectName: 'Workspace Root' };\n`
    );
    const config = loadZenConfig(nested, root);
    expect(config).toEqual({ projectName: 'Workspace Root' });
  });

  test('ignores a legacy zen.config.json file', () => {
    const dir = makeTempDir('zen-config-legacy');
    fs.writeFileSync(
      path.join(dir, 'zen.config.json'),
      JSON.stringify({ projectName: 'Legacy JSON Project' })
    );
    expect(loadZenConfig(dir, dir)).toBeNull();
  });

  test('returns null when no config file exists', () => {
    const dir = makeTempDir('zen-config-missing');
    expect(loadZenConfig(dir, dir)).toBeNull();
  });

  test('throws when the config default-exports a function', () => {
    const dir = makeTempDir('zen-config-fn');
    fs.writeFileSync(
      path.join(dir, 'zen.config.ts'),
      `export default () => ({ projectName: 'Fn' });\n`
    );
    expect(() => loadZenConfig(dir, dir)).toThrow(/plain object/);
  });

  test('throws when the config default-exports an array', () => {
    const dir = makeTempDir('zen-config-array');
    fs.writeFileSync(path.join(dir, 'zen.config.ts'), `export default [{ projectName: 'Arr' }];\n`);
    expect(() => loadZenConfig(dir, dir)).toThrow(/plain object/);
  });
});

test.describe('loadZenConfig ZEN_CONFIG_FILE override', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('loads the explicit file and skips base/profile discovery', () => {
    const dir = makeTempDir('zen-config-file-explicit');
    fs.mkdirSync(path.join(dir, 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'zen.config.ts'),
      `export default { projectName: 'Base Project' };\n`
    );
    fs.writeFileSync(
      path.join(dir, 'config', 'prod.ts'),
      `export default { projectName: 'Prod Project' };\n`
    );
    vi.stubEnv('ZEN_CONFIG_FILE', 'config/prod.ts');
    const config = loadZenConfig(dir, dir);
    expect(config).toEqual({ projectName: 'Prod Project' });
  });

  test('throws when ZEN_CONFIG_FILE points to a missing file', () => {
    const dir = makeTempDir('zen-config-file-missing');
    vi.stubEnv('ZEN_CONFIG_FILE', 'config/nope.ts');
    expect(() => loadZenConfig(dir, dir)).toThrow(/does not exist/);
  });
});

test.describe('resolveConfig consoleProgress resolution', () => {
  test('passes through valid consoleProgress strings unchanged', () => {
    for (const value of ['auto', 'line', 'dot'] as const) {
      expect(resolveConfig({ consoleProgress: value }, process.cwd()).consoleProgress).toBe(value);
    }
  });

  test('passes boolean consoleProgress through unchanged', () => {
    expect(resolveConfig(undefined, process.cwd()).consoleProgress).toBe('auto');
    expect(resolveConfig({ consoleProgress: false }, process.cwd()).consoleProgress).toBe(false);
    expect(resolveConfig({ consoleProgress: true }, process.cwd()).consoleProgress).toBe(true);
  });

  test('falls back to auto with a warning for an invalid consoleProgress', () => {
    const config = resolveConfig({ consoleProgress: 'bogus' as never }, process.cwd());
    expect(config.consoleProgress).toBe('auto');
    expect(
      (config.configWarnings ?? []).some((w) => w.includes('Unknown consoleProgress "bogus"'))
    ).toBe(true);
  });
});

test.describe('resolveConfig errorLog resolution', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('defaults to enabled when neither config nor environment sets it', () => {
    vi.stubEnv('ZEN_REPORTS_ERROR_LOG', '');
    expect(resolveConfig(undefined, process.cwd()).errorLog).toBe(true);
  });

  test('honors an inline errorLog false', () => {
    vi.stubEnv('ZEN_REPORTS_ERROR_LOG', '');
    expect(resolveConfig({ errorLog: false }, process.cwd()).errorLog).toBe(false);
  });

  test('lets ZEN_REPORTS_ERROR_LOG=false override an enabled config', () => {
    vi.stubEnv('ZEN_REPORTS_ERROR_LOG', 'false');
    expect(resolveConfig({ errorLog: true }, process.cwd()).errorLog).toBe(false);
  });

  test('lets ZEN_REPORTS_ERROR_LOG=true override a disabled config', () => {
    vi.stubEnv('ZEN_REPORTS_ERROR_LOG', 'true');
    expect(resolveConfig({ errorLog: false }, process.cwd()).errorLog).toBe(true);
  });
});

test.describe('resolveConfig systemNotices filtering', () => {
  test('keeps non-empty strings and drops invalid entries', () => {
    const config = resolveConfig(
      { systemNotices: ['notice one', 42, '', '   ', null] as never },
      process.cwd()
    );
    expect(config.systemNotices).toEqual(['notice one']);
  });

  test('resolves to undefined when no valid notices remain', () => {
    const config = resolveConfig({ systemNotices: [42, ''] as never }, process.cwd());
    expect(config.systemNotices).toBeUndefined();
  });
});

test.describe('resolveConfig enableHistory bare values and derived flags', () => {
  test('bare enableHistory false disables history without a history object', () => {
    const config = resolveConfig({ enableHistory: false }, process.cwd());
    expect(config.enableHistory).toBe(false);
    expect(config.history).toBeUndefined();
  });

  test('bare enableHistory auto keeps auto mode', () => {
    expect(resolveConfig({ enableHistory: 'auto' }, process.cwd()).enableHistory).toBe('auto');
  });

  test('invalid enableHistory falls back to auto with a warning', () => {
    const config = resolveConfig({ enableHistory: 'yes' as never }, process.cwd());
    expect(config.enableHistory).toBe('auto');
    expect(
      (config.configWarnings ?? []).some((w) => w.includes('Unknown enableHistory "yes"'))
    ).toBe(true);
  });

  test('marks custom theme and darkMode flags', () => {
    const defaults = resolveConfig(undefined, process.cwd());
    expect(defaults.isCustomTheme).toBe(false);
    expect(defaults.isCustomDarkMode).toBe(false);

    const custom = resolveConfig({ theme: 'Lotus', darkMode: 'dark' }, process.cwd());
    expect(custom.isCustomTheme).toBe(true);
    expect(custom.isCustomDarkMode).toBe(true);
  });

  test('marks the custom outputDir flag only for user-provided directories', () => {
    expect(resolveConfig(undefined, process.cwd()).isCustomOutputDir).toBe(false);
    expect(resolveConfig({ outputDir: 'custom-out' }, process.cwd()).isCustomOutputDir).toBe(true);
  });
});
