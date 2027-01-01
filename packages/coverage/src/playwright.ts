import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  CoverageFormat,
  CoverageReportPayload,
  CoverageThresholdConfig,
} from '@zen-reports/zen-core';
import { generateCoverageReports } from './formatters/index.js';
import type { V8ScriptCoverage } from './types.js';
import { collectV8CoverageWithSources } from './v8Mapper.js';

const RAW_SUBDIR = '.zen-coverage-raw';
const READ_CONCURRENCY = 16;

/**
 * Configuration options for Playwright browser JS coverage collection.
 */
export interface PlaywrightCoverageOptions {
  /** Report display title. Defaults to `'Playwright Coverage Report'`. */
  name?: string;
  /** Output directory for raw chunks and formatted reports. Defaults to `'coverage-e2e'`. */
  outputDir?: string;
  /** Output formats to emit on `generate()`. Defaults to `['cli', 'json', 'html']`. */
  formats?: CoverageFormat[];
  /** Project root used to resolve relative POSIX file paths. Defaults to `process.cwd()`. */
  rootDir?: string;
  /** Glob patterns of files to include. */
  include?: string[];
  /** Glob patterns of files to exclude. */
  exclude?: string[];
  /** Minimum coverage percentage thresholds. */
  thresholds?: CoverageThresholdConfig;
  /** Early filter on raw Playwright `page.coverage` entries. */
  entryFilter?: (entry: V8ScriptCoverage) => boolean;
  /** Filter applied on resolved source file paths after source-map resolution. */
  sourceFilter?: (sourcePath: string) => boolean;
  /** Output JSON filename inside `outputDir`. Defaults to `'coverage-final.json'`. */
  jsonFilename?: string;
  /** Whether to set `process.exitCode = 1` when thresholds fail. Defaults to `true`. */
  failOnThreshold?: boolean;
}

/**
 * Multi-worker safe collector for Playwright `page.coverage` V8 entries.
 */
export interface PlaywrightCoverageCollector {
  /** Persists a batch of raw V8 entries from a Playwright worker to disk. */
  add(entries: readonly V8ScriptCoverage[]): Promise<void>;
  /** Aggregates all worker entries, writes formatted reports, and returns the canonical payload. */
  generate(): Promise<CoverageReportPayload>;
  /** Removes any leftover raw coverage chunks from `outputDir/.zen-coverage-raw`. */
  clean(): Promise<void>;
}

/**
 * Reads all raw V8 JSON chunk files from `<outputDir>/.zen-coverage-raw` in bounded concurrent batches.
 *
 * @param rawDir - Path to the `.zen-coverage-raw` directory.
 * @returns Flattened array of raw `V8ScriptCoverage` entries and file count found.
 */
async function readRawEntries(
  rawDir: string
): Promise<{ entries: V8ScriptCoverage[]; fileCount: number }> {
  if (!fs.existsSync(rawDir)) {
    return { entries: [], fileCount: 0 };
  }
  const files = (await fs.promises.readdir(rawDir)).filter((f) => f.endsWith('.json')).sort();
  if (files.length === 0) {
    return { entries: [], fileCount: 0 };
  }

  const entries: V8ScriptCoverage[] = [];
  for (let i = 0; i < files.length; i += READ_CONCURRENCY) {
    const chunk = files.slice(i, i + READ_CONCURRENCY);
    const contents = await Promise.all(
      chunk.map((file) => fs.promises.readFile(path.join(rawDir, file), 'utf8').catch(() => null))
    );
    for (const raw of contents) {
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          entries.push(...(parsed as V8ScriptCoverage[]));
        }
      } catch {
        /* skip corrupted chunk */
      }
    }
  }
  return { entries, fileCount: files.length };
}

/**
 * Reads an existing canonical `CoverageReportPayload` from `jsonPath` if present and valid.
 *
 * @param jsonPath - Path to `coverage-final.json`.
 * @returns Parsed `CoverageReportPayload`, or `null` when missing or invalid.
 */
function readExistingReport(jsonPath: string): CoverageReportPayload | null {
  if (!fs.existsSync(jsonPath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>).schemaVersion === 1 &&
      Array.isArray((parsed as Record<string, unknown>).files)
    ) {
      return parsed as CoverageReportPayload;
    }
  } catch {
    /* ignore unreadable file */
  }
  return null;
}

/**
 * Creates a multi-worker Playwright V8 coverage collector that buffers raw browser
 * coverage entries on disk across parallel workers and generates zero-Istanbul
 * coverage reports during teardown.
 *
 * @param options - Collector, filtering, and output format configuration.
 * @returns `PlaywrightCoverageCollector` instance with `add`, `generate`, and `clean`.
 */
export function createPlaywrightCoverageCollector(
  options: PlaywrightCoverageOptions = {}
): PlaywrightCoverageCollector {
  const outputDir = path.resolve(options.outputDir ?? 'coverage-e2e');
  const rawDir = path.join(outputDir, RAW_SUBDIR);
  const jsonFilename = options.jsonFilename ?? 'coverage-final.json';

  return {
    async add(entries: readonly V8ScriptCoverage[]): Promise<void> {
      if (!entries || entries.length === 0) return;
      const filtered = options.entryFilter ? entries.filter(options.entryFilter) : entries;
      if (filtered.length === 0) return;
      await fs.promises.mkdir(rawDir, { recursive: true });
      const chunkPath = path.join(rawDir, `${process.pid}-${randomUUID()}.json`);
      await fs.promises.writeFile(chunkPath, JSON.stringify(filtered), 'utf8');
    },

    async generate(): Promise<CoverageReportPayload> {
      const { entries, fileCount } = await readRawEntries(rawDir);

      // Guard against double-generation when reporter.onEnd runs before globalTeardown
      // and already finalized + removed `.zen-coverage-raw`.
      if (fileCount === 0) {
        const existing = readExistingReport(path.join(outputDir, jsonFilename));
        if (existing) {
          return existing;
        }
      }

      const { report, sourceContents } = await collectV8CoverageWithSources({
        entries,
        runner: 'playwright',
        rootDir: options.rootDir ?? process.cwd(),
        include: options.include,
        exclude: options.exclude,
        entryFilter: options.entryFilter,
        sourceFilter: options.sourceFilter,
        thresholds: options.thresholds ?? null,
      });

      generateCoverageReports({
        report,
        formats: options.formats ?? ['cli', 'json', 'html'],
        outputDir,
        rootDir: options.rootDir ?? process.cwd(),
        name: options.name ?? 'Playwright Coverage Report',
        sourceContents,
        jsonFilename,
        failOnThreshold: options.failOnThreshold,
      });

      await fs.promises.rm(rawDir, { recursive: true, force: true });
      return report;
    },

    async clean(): Promise<void> {
      await fs.promises.rm(rawDir, { recursive: true, force: true });
    },
  };
}

/**
 * Helper for Playwright `globalTeardown` that finalizes and writes the coverage report.
 *
 * @param options - Collector options matching the worker fixture configuration.
 * @returns Generated `CoverageReportPayload`.
 */
export async function finalizePlaywrightCoverage(
  options: PlaywrightCoverageOptions = {}
): Promise<CoverageReportPayload> {
  const collector = createPlaywrightCoverageCollector(options);
  return collector.generate();
}
