import {
  normalizeCoverageFilePath,
  type CoverageFilePayload,
  type CoverageReportPayload,
  type CoverageThresholdConfig,
} from '@zen-reports/zen-core';
import {
  computeFileMetricsFromLineHits,
  evaluateCoverageThresholds,
  summarizeCoverageFiles,
} from './v8Mapper.js';

/**
 * Options for merging multiple `CoverageReportPayload` objects.
 */
export interface MergeCoverageReportsOptions {
  /** Runner label on the merged report. Defaults to `'merged'`. */
  runner?: string;
  /** Optional thresholds override evaluated against the merged summary. */
  thresholds?: CoverageThresholdConfig | null;
  /** ISO-8601 timestamp override for deterministic testing. */
  generatedAt?: string;
}

/**
 * Combines multiple `CoverageReportPayload` objects (e.g. unit + E2E) by summing
 * `lineHits` per normalized `filePath` and recomputing per-file and overall summaries.
 *
 * @param reports - Array of coverage payloads to merge.
 * @param options - Optional runner name, thresholds, and timestamp overrides.
 * @returns Merged `CoverageReportPayload`.
 */
export function mergeCoverageReports(
  reports: readonly CoverageReportPayload[],
  options: MergeCoverageReportsOptions = {}
): CoverageReportPayload {
  const fileLineHits = new Map<string, Map<string, number>>();
  const fallbackSummaries = new Map<string, CoverageFilePayload['summary']>();

  for (const report of reports) {
    for (const file of report.files) {
      const normalizedPath = normalizeCoverageFilePath(file.filePath);
      if (!normalizedPath) continue;

      if (file.lineHits && Object.keys(file.lineHits).length > 0) {
        let lineMap = fileLineHits.get(normalizedPath);
        if (!lineMap) {
          lineMap = new Map<string, number>();
          fileLineHits.set(normalizedPath, lineMap);
        }
        for (const [lineNum, hits] of Object.entries(file.lineHits)) {
          lineMap.set(lineNum, (lineMap.get(lineNum) ?? 0) + hits);
        }
      } else if (!fileLineHits.has(normalizedPath)) {
        const prev = fallbackSummaries.get(normalizedPath);
        if (!prev || file.summary.linesCovered > prev.linesCovered) {
          fallbackSummaries.set(normalizedPath, file.summary);
        }
      }
    }
  }

  const allFilePaths = new Set<string>([...fileLineHits.keys(), ...fallbackSummaries.keys()]);
  const mergedFiles: CoverageFilePayload[] = Array.from(allFilePaths)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((filePath) => {
      const lineMap = fileLineHits.get(filePath);
      if (lineMap) {
        const lineHits: Record<string, number> = {};
        const sortedKeys = Array.from(lineMap.keys()).sort((a, b) => Number(a) - Number(b));
        for (const key of sortedKeys) {
          lineHits[key] = lineMap.get(key) ?? 0;
        }
        return {
          filePath,
          summary: computeFileMetricsFromLineHits(lineHits),
          lineHits,
        };
      }

      return {
        filePath,
        summary: fallbackSummaries.get(filePath)!,
      };
    });

  const summary = summarizeCoverageFiles(mergedFiles);
  const resolvedThresholds =
    options.thresholds !== undefined
      ? options.thresholds
      : (reports.find((r) => r.thresholds != null)?.thresholds ?? null);
  const thresholdPassed = evaluateCoverageThresholds(summary, resolvedThresholds);

  return {
    schemaVersion: 1,
    runner: options.runner ?? 'merged',
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    summary,
    thresholds: resolvedThresholds,
    thresholdPassed,
    files: mergedFiles,
  };
}
