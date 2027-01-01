import type {
  CoverageConfig,
  CoverageFilePayload,
  CoverageFormat,
  CoverageMetrics,
  CoverageReportPayload,
  CoverageThresholdConfig,
} from '@zen-reports/zen-core';

/**
 * Single V8 byte/UTF-16 range execution count within a function.
 */
export interface V8CoverageRange {
  startOffset: number;
  endOffset: number;
  count: number;
}

/**
 * V8 coverage information for a single JS function or top-level script.
 */
export interface V8FunctionCoverage {
  functionName: string;
  ranges: V8CoverageRange[];
  isBlockCoverage: boolean;
}

/**
 * Raw V8 ScriptCoverage entry emitted by `node:inspector`, `NODE_V8_COVERAGE`,
 * or Playwright `page.coverage.stopJSCoverage()`.
 */
export interface V8ScriptCoverage {
  scriptId?: string;
  url: string;
  source?: string;
  functions: V8FunctionCoverage[];
  /** Optional wrapper prefix length (e.g. Vitest SSR wrapper offset) subtracted from V8 offsets. */
  startOffset?: number;
  /** Optional explicit source map supplied by a bundler/transform pipeline (e.g. Vite). */
  sourceMap?: RawSourceMap | null;
}

/**
 * Standard v3 Source Map JSON structure.
 */
export interface RawSourceMap {
  version: number;
  sources: Array<string | null>;
  sourcesContent?: Array<string | null>;
  names?: string[];
  mappings: string;
  sourceRoot?: string;
  file?: string;
}

/**
 * Optional callback resolving transformed code and source map for a script URL.
 */
export type V8SourceResolver = (
  scriptUrl: string
) => Promise<{ code?: string; map?: RawSourceMap | null } | null>;

/**
 * Options for converting V8 `ScriptCoverage` entries into a `CoverageReportPayload`.
 */
export interface CollectV8CoverageOptions {
  /** Raw V8 coverage entries to process. */
  entries: readonly V8ScriptCoverage[];
  /** Runner identifier recorded on the report (e.g. `'playwright'`, `'vitest'`, `'node'`). */
  runner?: string;
  /** Project root directory used to compute relative POSIX `filePath` values. Defaults to `process.cwd()`. */
  rootDir?: string;
  /** Glob patterns of files to include (matched against relative POSIX `filePath`). */
  include?: string[];
  /** Glob patterns of files to exclude (matched against relative POSIX `filePath`). */
  exclude?: string[];
  /** Optional early filter predicate applied to each raw V8 entry before source-map decoding. */
  entryFilter?: (entry: V8ScriptCoverage) => boolean;
  /** Optional filter predicate applied to resolved source file paths before relative normalization. */
  sourceFilter?: (sourcePath: string) => boolean;
  /** Minimum coverage percentage thresholds to evaluate. */
  thresholds?: CoverageThresholdConfig | null;
  /** Optional resolver supplying script source code and source maps (e.g. from Vite). */
  sourceResolver?: V8SourceResolver;
  /** ISO-8601 timestamp override for deterministic output. */
  generatedAt?: string;
}

/**
 * Options for formatting and writing coverage reports to disk/stdout.
 */
export interface GenerateCoverageReportsOptions {
  /** Coverage report payload to render. */
  report: CoverageReportPayload;
  /** Output formats to emit. Defaults to `['cli', 'json']`. */
  formats?: CoverageFormat[];
  /** Target output directory for file-based formatters. Defaults to `'coverage'`. */
  outputDir?: string;
  /** Project root directory used to resolve original source files for HTML source viewing. */
  rootDir?: string;
  /** Report title shown in HTML/Markdown headers. */
  name?: string;
  /** Optional map of `filePath` -> original source text when source files are not on disk. */
  sourceContents?: ReadonlyMap<string, string>;
  /** Filename for the JSON formatter output inside `outputDir`. Defaults to `'coverage-final.json'`. */
  jsonFilename?: string;
  /** When true and `GITHUB_STEP_SUMMARY` is set, appends the Markdown summary to the step summary file. */
  writeGithubStepSummary?: boolean;
  /** When true (default), sets `process.exitCode = 1` if `thresholdPassed === false`, regardless of which output formats are enabled. */
  failOnThreshold?: boolean;
}

/**
 * Result returned by `generateCoverageReports`.
 */
export interface GenerateCoverageReportsResult {
  cliOutput?: string;
  markdownOutput?: string;
  jsonPath?: string;
  htmlPath?: string;
  markdownPath?: string;
  thresholdPassed: boolean | null;
}

export type {
  CoverageConfig,
  CoverageFilePayload,
  CoverageFormat,
  CoverageMetrics,
  CoverageReportPayload,
  CoverageThresholdConfig,
};
