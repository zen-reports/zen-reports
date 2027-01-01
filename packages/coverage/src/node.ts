import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as v8 from 'node:v8';
import type {
  CoverageFormat,
  CoverageReportPayload,
  CoverageThresholdConfig,
} from '@zen-reports/zen-core';
import { generateCoverageReports } from './formatters/index.js';
import type { V8ScriptCoverage } from './types.js';
import { collectV8CoverageWithSources } from './v8Mapper.js';

/**
 * Options for collecting V8 coverage produced by Node's `NODE_V8_COVERAGE` directory.
 */
export interface CollectNodeV8CoverageOptions {
  /** Directory containing V8 `coverage-*.json` files. Defaults to `process.env.NODE_V8_COVERAGE`. */
  v8CoverageDir?: string;
  /** Report title for HTML/Markdown/CLI outputs. Defaults to `'Node Test Coverage Report'`. */
  name?: string;
  /** Output directory for formatted reports. Defaults to `'coverage'`. */
  outputDir?: string;
  /** Output formats to emit. Defaults to `['cli', 'json']`. */
  formats?: CoverageFormat[];
  /** Project root used to compute relative POSIX file paths. Defaults to `process.cwd()`. */
  rootDir?: string;
  /** Glob patterns of files to include. */
  include?: string[];
  /** Glob patterns of files to exclude. */
  exclude?: string[];
  /** Minimum coverage percentage thresholds. */
  thresholds?: CoverageThresholdConfig;
  /** Call `v8.takeCoverage()` before reading files from `v8CoverageDir`. Defaults to `false`. */
  flushInProcess?: boolean;
  /** Remove `v8CoverageDir` after reading all V8 JSON files. Defaults to `false`. */
  cleanV8Dir?: boolean;
  /** Set `process.exitCode = 1` when thresholds fail. Defaults to `true`. */
  failOnThreshold?: boolean;
}

/**
 * Options for executing `node --test` in a child process with `NODE_V8_COVERAGE` enabled.
 */
export interface RunNodeTestsWithCoverageOptions extends Omit<
  CollectNodeV8CoverageOptions,
  'v8CoverageDir' | 'flushInProcess' | 'cleanV8Dir'
> {
  /** Arguments passed to `node --test` (e.g. test file globs or paths). */
  testArgs?: string[];
  /** Working directory for the test process. Defaults to `rootDir ?? process.cwd()`. */
  cwd?: string;
  /** Extra Node flags placed before `--test` (e.g. `['--enable-source-maps']`). */
  nodeArgs?: string[];
  /** Additional environment variables passed to the child process. */
  env?: Record<string, string | undefined>;
}

/**
 * Reads all raw `V8ScriptCoverage` entries from `coverage-*.json` files inside `v8Dir`.
 *
 * @param v8Dir - Directory populated by Node's `NODE_V8_COVERAGE`.
 * @returns Combined array of `V8ScriptCoverage` entries.
 */
function readNodeV8DirEntries(v8Dir: string): V8ScriptCoverage[] {
  if (!fs.existsSync(v8Dir)) {
    return [];
  }
  const files = fs
    .readdirSync(v8Dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const entries: V8ScriptCoverage[] = [];

  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(v8Dir, file), 'utf8')) as {
        result?: V8ScriptCoverage[];
      };
      if (Array.isArray(parsed.result)) {
        entries.push(...parsed.result);
      }
    } catch {
      /* skip malformed coverage file */
    }
  }
  return entries;
}

/**
 * Collects Node `NODE_V8_COVERAGE` data from disk, maps it to a canonical
 * `CoverageReportPayload`, and emits configured report formats.
 *
 * @param options - Directory, filtering, threshold, and output format options.
 * @returns Canonical `CoverageReportPayload` with `runner: 'node'`.
 */
export async function collectNodeV8Coverage(
  options: CollectNodeV8CoverageOptions = {}
): Promise<CoverageReportPayload> {
  if (options.flushInProcess) {
    v8.takeCoverage();
  }

  const v8Dir = options.v8CoverageDir ?? process.env.NODE_V8_COVERAGE;
  if (!v8Dir) {
    throw new Error(
      'NODE_V8_COVERAGE directory is not set; pass v8CoverageDir or set process.env.NODE_V8_COVERAGE.'
    );
  }

  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const entries = readNodeV8DirEntries(path.resolve(v8Dir));

  const { report, sourceContents } = await collectV8CoverageWithSources({
    entries,
    runner: 'node',
    rootDir,
    include: options.include,
    exclude: options.exclude,
    thresholds: options.thresholds ?? null,
  });

  generateCoverageReports({
    report,
    formats: options.formats ?? ['cli', 'json'],
    outputDir: options.outputDir ?? 'coverage',
    rootDir,
    name: options.name ?? 'Node Test Coverage Report',
    sourceContents,
    failOnThreshold: options.failOnThreshold,
  });

  if (options.cleanV8Dir) {
    await fs.promises.rm(v8Dir, { recursive: true, force: true });
  }

  return report;
}

/**
 * Executes `node --test` with `NODE_V8_COVERAGE` pointing to an isolated temporary
 * directory, then collects and formats the coverage report.
 *
 * @param options - Node test arguments, coverage filters, and report output options.
 * @returns Process exit code and generated `CoverageReportPayload`.
 */
export async function runNodeTestsWithCoverage(
  options: RunNodeTestsWithCoverageOptions = {}
): Promise<{ exitCode: number; report: CoverageReportPayload }> {
  const cwd = path.resolve(options.cwd ?? options.rootDir ?? process.cwd());
  const tmpV8Dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'zen-node-cov-'));

  try {
    const args = [...(options.nodeArgs ?? []), '--test', ...(options.testArgs ?? [])];
    const exitCode = await new Promise<number>((resolveCode, reject) => {
      const child = spawn(process.execPath, args, {
        cwd,
        stdio: 'inherit',
        env: {
          ...process.env,
          ...options.env,
          NODE_V8_COVERAGE: tmpV8Dir,
        },
      });
      child.on('error', reject);
      child.on('close', (code) => resolveCode(code ?? 1));
    });

    const report = await collectNodeV8Coverage({
      ...options,
      rootDir: options.rootDir ?? cwd,
      v8CoverageDir: tmpV8Dir,
      cleanV8Dir: false,
    });

    return { exitCode, report };
  } finally {
    await fs.promises.rm(tmpV8Dir, { recursive: true, force: true });
  }
}
