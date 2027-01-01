import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import inspector from 'node:inspector/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CoverageFormat,
  CoverageReportPayload,
  CoverageThresholdConfig,
} from '@zen-reports/zen-core';
import { generateCoverageReports } from './formatters/index.js';
import type { RawSourceMap, V8ScriptCoverage, V8SourceResolver } from './types.js';
import { collectV8CoverageWithSources } from './v8Mapper.js';

/**
 * Minimal Vitest runtime/provider interfaces modeled locally so `@zen-reports/zen-coverage`
 * works across Vitest versions without tight coupling to internal Vitest chunks.
 */
export interface VitestRuntimeCoverageOptions {
  isolate?: boolean;
  autoAttachSubprocess?: boolean;
  reportsDirectory?: string;
  moduleExecutionInfo?: Map<string, { startOffset: number }>;
  coverageFilesDirectory?: string;
}

export interface VitestAfterSuiteRunMeta {
  coverage: unknown;
  environment?: string;
  projectName?: string;
  testFiles: string[];
}

export interface VitestReportContext {
  allTestsRun?: boolean;
}

interface VitestViteEnvironment {
  transformRequest?: (url: string) => Promise<{ code?: string; map?: RawSourceMap | null } | null>;
}

interface VitestProjectLike {
  config?: { root?: string };
  vite?: {
    environments?: Record<string, VitestViteEnvironment>;
  };
}

export interface VitestContextLike {
  config: {
    root: string;
    watch?: boolean;
    shard?: { index: number; count: number };
    coverage?: Record<string, unknown>;
  };
  _coverageOptions?: Record<string, unknown>;
  logger?: {
    log?: (...args: unknown[]) => void;
    error?: (...args: unknown[]) => void;
    warn?: (...args: unknown[]) => void;
  };
  getRootProject?: () => VitestProjectLike;
  getProjectByName?: (name: string) => VitestProjectLike | undefined;
}

/**
 * Vitest `CoverageProvider` implementation backed by `node:inspector` V8 coverage
 * and Vite module source maps without Istanbul dependencies.
 */
export class ZenVitestCoverageProvider {
  name = 'custom';
  private ctx!: VitestContextLike;
  private options: Record<string, unknown> = {};
  private coverageFilesDirectory = '';
  private reportsDirectory = '';
  private coverageFiles = new Map<string, Record<string, Record<string, string>>>();
  private sourceContentsByReport = new WeakMap<CoverageReportPayload, Map<string, string>>();

  /**
   * Initializes the provider with Vitest's context and resolves coverage options.
   *
   * @param ctx - Vitest runner context.
   * @returns {void}
   */
  initialize(ctx: VitestContextLike): void {
    this.ctx = ctx;
    const raw = (ctx._coverageOptions ?? ctx.config.coverage ?? {}) as Record<string, unknown>;
    const root = ctx.config.root || process.cwd();
    const reportsDir = path.resolve(
      root,
      typeof raw.reportsDirectory === 'string' && raw.reportsDirectory
        ? raw.reportsDirectory
        : 'coverage'
    );
    this.reportsDirectory = reportsDir;
    this.coverageFilesDirectory = path.join(reportsDir, '.tmp-zen-coverage');
    this.options = {
      provider: 'custom',
      enabled: raw.enabled ?? false,
      clean: raw.clean ?? true,
      cleanOnRerun: raw.cleanOnRerun ?? true,
      reportsDirectory: reportsDir,
      exclude: Array.isArray(raw.exclude) ? raw.exclude : ['**/node_modules/**'],
      include: Array.isArray(raw.include) ? raw.include : undefined,
      reportOnFailure: raw.reportOnFailure ?? true,
      allowExternal: raw.allowExternal ?? false,
      processingConcurrency: raw.processingConcurrency ?? 20,
      reporter: Array.isArray(raw.reporter) ? raw.reporter : ['text', 'json', 'html'],
      excludeAfterRemap: raw.excludeAfterRemap ?? false,
      ignoreClassMethods: raw.ignoreClassMethods ?? [],
      skipFull: raw.skipFull ?? false,
      watermarks: raw.watermarks ?? {},
      autoAttachSubprocess: raw.autoAttachSubprocess ?? false,
      thresholds: raw.thresholds,
      ...raw,
    };
  }

  /**
   * Returns normalized coverage options expected by Vitest internals.
   *
   * @returns Resolved coverage options object.
   */
  resolveOptions(): Record<string, unknown> {
    return this.options;
  }

  /**
   * Cleans previous reports and initializes the temporary V8 chunk directory.
   *
   * @param clean - Whether to remove existing report artifacts in `reportsDirectory`.
   * @returns Resolves when directories are ready.
   */
  async clean(clean = true): Promise<void> {
    if (clean && this.reportsDirectory && fs.existsSync(this.reportsDirectory)) {
      await fs.promises.rm(this.reportsDirectory, { recursive: true, force: true });
    }
    if (this.coverageFilesDirectory && fs.existsSync(this.coverageFilesDirectory)) {
      await fs.promises.rm(this.coverageFilesDirectory, { recursive: true, force: true });
    }
    if (this.coverageFilesDirectory) {
      await fs.promises.mkdir(this.coverageFilesDirectory, { recursive: true });
    }
    this.coverageFiles.clear();
  }

  /**
   * Records a raw V8 coverage file path written by `takeCoverage` after a test suite runs.
   *
   * @param meta - Suite completion metadata containing the written coverage file path.
   * @returns {void}
   */
  onAfterSuiteRun(meta: VitestAfterSuiteRunMeta): void {
    if (!meta.coverage || typeof meta.coverage !== 'string') return;
    const projectKey = meta.projectName || 'default';
    const envKey = meta.environment || 'ssr';
    let byEnv = this.coverageFiles.get(projectKey);
    if (!byEnv) {
      byEnv = {};
      this.coverageFiles.set(projectKey, byEnv);
    }
    byEnv[envKey] ??= {};
    byEnv[envKey][meta.testFiles.join(',')] = meta.coverage;
  }

  /**
   * Generates a canonical `CoverageReportPayload` from collected suite V8 coverage files
   * and Vite module source maps.
   *
   * @param _reportContext - Vitest report context.
   * @returns Canonical `CoverageReportPayload`.
   */
  async generateCoverage(_reportContext: VitestReportContext = {}): Promise<CoverageReportPayload> {
    const rootDir = this.ctx?.config?.root || process.cwd();
    const allEntries: V8ScriptCoverage[] = [];
    const sourceMapCache = new Map<string, { code?: string; map?: RawSourceMap | null } | null>();
    const rawConcurrency = Number(this.options.processingConcurrency);
    const concurrency =
      Number.isFinite(rawConcurrency) && rawConcurrency >= 1 ? Math.trunc(rawConcurrency) : 16;

    for (const [projectName, byEnv] of this.coverageFiles.entries()) {
      const project =
        this.ctx?.getProjectByName?.(projectName) ?? this.ctx?.getRootProject?.() ?? undefined;

      for (const [environment, byFiles] of Object.entries(byEnv)) {
        const viteEnv = project?.vite?.environments?.[environment];
        const coveragePaths = Object.values(byFiles).filter((p) => fs.existsSync(p));
        const pendingTransformUrls = new Set<string>();

        for (let i = 0; i < coveragePaths.length; i += concurrency) {
          const pathBatch = coveragePaths.slice(i, i + concurrency);
          const rawFiles = await Promise.all(
            pathBatch.map((coveragePath) =>
              fs.promises.readFile(coveragePath, 'utf8').catch(() => null)
            )
          );
          for (const raw of rawFiles) {
            if (!raw) continue;
            try {
              const parsed = JSON.parse(raw) as { result?: V8ScriptCoverage[] };
              for (const entry of parsed.result ?? []) {
                allEntries.push(entry);
                if (viteEnv?.transformRequest && !sourceMapCache.has(entry.url)) {
                  pendingTransformUrls.add(entry.url);
                }
              }
            } catch {
              /* skip unreadable raw coverage file */
            }
          }
        }

        if (viteEnv?.transformRequest && pendingTransformUrls.size > 0) {
          const urls = Array.from(pendingTransformUrls);
          for (let i = 0; i < urls.length; i += concurrency) {
            const urlBatch = urls.slice(i, i + concurrency);
            await Promise.all(
              urlBatch.map(async (entryUrl) => {
                try {
                  const target = entryUrl.startsWith('file://')
                    ? fileURLToPath(entryUrl)
                    : entryUrl;
                  const transformed = await viteEnv.transformRequest!(target);
                  sourceMapCache.set(entryUrl, transformed ?? null);
                } catch {
                  sourceMapCache.set(entryUrl, null);
                }
              })
            );
          }
        }
      }
    }

    const sourceResolver: V8SourceResolver = async (url) => sourceMapCache.get(url) ?? null;

    const rawThresholds = this.options.thresholds as CoverageThresholdConfig | undefined;
    const thresholds: CoverageThresholdConfig | null = rawThresholds
      ? {
          ...(rawThresholds.lines !== undefined ? { lines: rawThresholds.lines } : {}),
          ...(rawThresholds.statements !== undefined
            ? { statements: rawThresholds.statements }
            : {}),
          ...(rawThresholds.functions !== undefined ? { functions: rawThresholds.functions } : {}),
          ...(rawThresholds.branches !== undefined ? { branches: rawThresholds.branches } : {}),
        }
      : null;

    const { report, sourceContents } = await collectV8CoverageWithSources({
      entries: allEntries,
      runner: 'vitest',
      rootDir,
      include: Array.isArray(this.options.include) ? (this.options.include as string[]) : undefined,
      exclude: Array.isArray(this.options.exclude)
        ? (this.options.exclude as string[])
        : ['**/node_modules/**'],
      thresholds: thresholds && Object.keys(thresholds).length > 0 ? thresholds : null,
      sourceResolver,
    });

    this.sourceContentsByReport.set(report, sourceContents);
    return report;
  }

  /**
   * Formats and writes coverage reports (`cli`, `json`, `html`, `markdown`) for the
   * generated `CoverageReportPayload` and cleans up temporary files.
   *
   * @param coverage - Generated `CoverageReportPayload` from `generateCoverage`.
   * @param _reportContext - Vitest report context.
   * @returns Resolves once reports are written.
   */
  async reportCoverage(
    coverage: CoverageReportPayload,
    _reportContext: VitestReportContext = {}
  ): Promise<void> {
    const formats = resolveVitestFormats(this.options.reporter);
    const sourceContents = this.sourceContentsByReport.get(coverage);
    const failOnThreshold = this.options.failOnThreshold !== false;

    const result = generateCoverageReports({
      report: coverage,
      formats,
      outputDir: this.reportsDirectory || 'coverage',
      rootDir: this.ctx?.config?.root || process.cwd(),
      name: 'Vitest Coverage Report',
      sourceContents,
      failOnThreshold,
    });

    if (result.thresholdPassed === false && failOnThreshold && !formats.includes('cli')) {
      const msg = 'ERROR: Coverage thresholds were not met.';
      if (this.ctx?.logger?.error) {
        this.ctx.logger.error(msg);
      } else {
        console.error(msg);
      }
    }

    if (this.coverageFilesDirectory && fs.existsSync(this.coverageFilesDirectory)) {
      await fs.promises.rm(this.coverageFilesDirectory, { recursive: true, force: true });
    }
  }
}

/**
 * Maps Vitest `coverage.reporter` configuration values onto Zen `CoverageFormat` values.
 *
 * @param rawReporters - Raw Vitest `reporter` config option.
 * @returns Deduplicated array of `CoverageFormat` values.
 */
function resolveVitestFormats(rawReporters: unknown): CoverageFormat[] {
  const formats = new Set<CoverageFormat>(['json']);
  const list = Array.isArray(rawReporters) ? rawReporters : [];
  for (const item of list) {
    const name = Array.isArray(item) ? item[0] : item;
    if (name === 'text' || name === 'text-summary' || name === 'cli') {
      formats.add('cli');
    } else if (name === 'html' || name === 'html-spa') {
      formats.add('html');
    } else if (name === 'markdown' || name === 'md') {
      formats.add('markdown');
    } else if (name === 'json' || name === 'json-summary') {
      formats.add('json');
    }
  }
  return Array.from(formats);
}

/**
 * Checks whether a V8 script entry from a Vitest worker should be kept.
 *
 * @param url - Raw script URL.
 * @returns `true` if the entry belongs to user code rather than Vitest/Node internals.
 */
function shouldKeepVitestEntry(url: string): boolean {
  if (!url.startsWith('file://')) return false;
  if (url.includes('/node_modules/') || url.includes('\\node_modules\\')) return false;
  if (url.includes('/@id/@vitest/') || url.includes('/@vite/client')) return false;
  return true;
}

/**
 * Creates a fresh `ZenVitestCoverageProvider` instance.
 *
 * @returns New `ZenVitestCoverageProvider` instance.
 */
export function createVitestCoverageProvider(): ZenVitestCoverageProvider {
  return new ZenVitestCoverageProvider();
}

/** Process-global key that persists V8 coverage worker state across Vitest module re-evaluations. */
const COVERAGE_STATE_KEY = '__zenVitestCoverageState__';

interface ZenVitestCoverageWorkerState {
  enabled: boolean;
  session: inspector.Session | null;
  subprocessCoverageDir?: string;
}

/**
 * Retrieves or lazily creates the process-global V8 coverage worker state.
 *
 * Vitest re-evaluates custom provider modules between isolated test files, so module-level
 * bindings would lose the active inspector session mid-run. Storing the state on `globalThis`
 * keeps it alive for the lifetime of the worker process, mirroring how `@vitest/coverage-v8`
 * persists its singleton through native import caching.
 *
 * @returns The mutable worker state shared across module re-evaluations.
 */
function getWorkerCoverageState(): ZenVitestCoverageWorkerState {
  const globals = globalThis as Record<string, unknown>;
  if (!globals[COVERAGE_STATE_KEY]) {
    globals[COVERAGE_STATE_KEY] = { enabled: false, session: null };
  }
  return globals[COVERAGE_STATE_KEY] as ZenVitestCoverageWorkerState;
}

const vitestCoverageModule = {
  /**
   * Starts V8 precise coverage inside a Vitest worker thread/process.
   *
   * @param options - Vitest runtime coverage startup options.
   * @returns Resolves once the profiler session is active.
   */
  async startCoverage(options: VitestRuntimeCoverageOptions = {}): Promise<void> {
    const state = getWorkerCoverageState();
    if (options.isolate === false && state.enabled) {
      return;
    }
    state.enabled = true;
    if (options.autoAttachSubprocess && options.reportsDirectory) {
      state.subprocessCoverageDir = path.resolve(options.reportsDirectory, '.tmp', randomUUID());
      process.env.NODE_V8_COVERAGE = state.subprocessCoverageDir;
    }
    state.session ||= new inspector.Session();
    const session = state.session;
    session.connect();
    await session.post('Profiler.enable');
    await session.post('Profiler.startPreciseCoverage', {
      callCount: true,
      detailed: true,
    });
  },

  /**
   * Collects V8 precise coverage after a test suite completes and writes a raw chunk
   * into `coverageFilesDirectory`.
   *
   * @param options - Runtime options including `coverageFilesDirectory` and `moduleExecutionInfo`.
   * @returns Path to the written raw V8 coverage file.
   */
  async takeCoverage(options: VitestRuntimeCoverageOptions = {}): Promise<string> {
    const state = getWorkerCoverageState();
    if (!state.session) {
      throw new Error('Zen Vitest coverage session is not active.');
    }
    const coverage = await state.session.post('Profiler.takePreciseCoverage');
    const result: Array<V8ScriptCoverage & { startOffset?: number }> = [];

    for (const entry of coverage.result) {
      if (!shouldKeepVitestEntry(entry.url)) continue;
      let startOffset: number;
      try {
        const fsPath = fileURLToPath(entry.url).replace(/\\/g, '/');
        startOffset = options.moduleExecutionInfo?.get(fsPath)?.startOffset ?? 0;
      } catch {
        startOffset = 0;
      }
      result.push({
        ...(entry as V8ScriptCoverage),
        startOffset,
      });
    }

    const subprocessDir = state.subprocessCoverageDir;
    if (subprocessDir && fs.existsSync(subprocessDir)) {
      const files = await fs.promises.readdir(subprocessDir);
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const fullPath = path.join(subprocessDir, file);
        const content = await fs.promises.readFile(fullPath, 'utf8');
        await fs.promises.rm(fullPath, { force: true });
        const json = JSON.parse(content) as { result?: V8ScriptCoverage[] };
        for (const entry of json.result ?? []) {
          if (shouldKeepVitestEntry(entry.url)) {
            result.push({ ...entry, startOffset: 0 });
          }
        }
      }
    }

    const dir = options.coverageFilesDirectory;
    if (!dir) {
      throw new Error('coverageFilesDirectory is required for Vitest takeCoverage.');
    }
    await fs.promises.mkdir(dir, { recursive: true });
    const outFile = path.join(dir, `coverage-${process.pid}-${randomUUID()}.json`);
    await fs.promises.writeFile(outFile, JSON.stringify({ result }), 'utf8');
    return outFile;
  },

  /**
   * Stops V8 precise coverage and disconnects the inspector session.
   *
   * @param options - Vitest runtime stop options.
   * @returns Resolves once the session is closed.
   */
  async stopCoverage(options: VitestRuntimeCoverageOptions = {}): Promise<void> {
    if (options.isolate === false) {
      return;
    }
    const state = getWorkerCoverageState();
    if (!state.session) return;
    await state.session.post('Profiler.stopPreciseCoverage');
    await state.session.post('Profiler.disable');
    state.session.disconnect();
    state.session = null;
  },

  /**
   * Returns the `ZenVitestCoverageProvider` instance consumed by Vitest's main process.
   *
   * @returns `ZenVitestCoverageProvider` instance.
   */
  getProvider(): ZenVitestCoverageProvider {
    return createVitestCoverageProvider();
  },
};

export default vitestCoverageModule;
