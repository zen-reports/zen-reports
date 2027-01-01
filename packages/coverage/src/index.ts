export {
  decodeSourceMapMappings,
  decodeVlq,
  extractSourceMappingUrl,
  resolveMappedSourcePath,
  resolveSourceMap,
  stripUrlQueryAndHash,
} from './sourcemap.js';
export type { DecodedMappingSegment } from './sourcemap.js';

export {
  collectV8Coverage,
  collectV8CoverageWithSources,
  computeFileMetricsFromLineHits,
  computeLineStartOffsets,
  evaluateCoverageThresholds,
  findNonExecutableLines,
  flattenV8Ranges,
  matchesCoverageGlobs,
  summarizeCoverageFiles,
} from './v8Mapper.js';
export type { CollectV8CoverageResult, FlattenedInterval } from './v8Mapper.js';

export { mergeCoverageReports } from './merger.js';
export type { MergeCoverageReportsOptions } from './merger.js';

export { formatCliReport, formatPct, formatUncoveredLines } from './formatters/cli.js';
export type { FormatCliReportOptions } from './formatters/cli.js';
export { formatMarkdownReport, writeMarkdownReport } from './formatters/markdown.js';
export { generateHtmlCoverageReport } from './formatters/html.js';
export { writeJsonCoverageReport } from './formatters/json.js';
export { generateCoverageReports } from './formatters/index.js';

export type {
  CollectV8CoverageOptions,
  CoverageConfig,
  CoverageFilePayload,
  CoverageFormat,
  CoverageMetrics,
  CoverageReportPayload,
  CoverageThresholdConfig,
  GenerateCoverageReportsOptions,
  GenerateCoverageReportsResult,
  RawSourceMap,
  V8CoverageRange,
  V8FunctionCoverage,
  V8ScriptCoverage,
  V8SourceResolver,
} from './types.js';
