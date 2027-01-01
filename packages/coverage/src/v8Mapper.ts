import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeCoveragePct,
  evaluateCoverageThresholds,
  normalizeCoverageFilePath,
  type CoverageFilePayload,
  type CoverageMetrics,
  type CoverageReportPayload,
} from '@zen-reports/zen-core';
import {
  decodeSourceMapMappings,
  resolveMappedSourcePath,
  resolveSourceMap,
  stripUrlQueryAndHash,
  type DecodedMappingSegment,
} from './sourcemap.js';
import type { CollectV8CoverageOptions, V8FunctionCoverage } from './types.js';

/**
 * Disjoint generated-code UTF-16 interval with its effective execution count.
 */
export interface FlattenedInterval {
  start: number;
  end: number;
  count: number;
}

interface IndexedRange {
  start: number;
  end: number;
  count: number;
  span: number;
  order: number;
}

const DEFAULT_EXCLUDE_GLOBS = ['**/node_modules/**'];

/**
 * Flattens nested V8 function/block ranges into sorted disjoint intervals where
 * the innermost (smallest-span, latest-declared) range determines the hit count.
 *
 * @param functions - V8 function coverage entries for a single script.
 * @param codeLength - UTF-16 length of the generated script source.
 * @param wrapperLength - Optional wrapper prefix offset subtracted from V8 offsets.
 * @returns Sorted disjoint intervals covering executed/uncovered script spans.
 */
export function flattenV8Ranges(
  functions: readonly V8FunctionCoverage[],
  codeLength: number,
  wrapperLength = 0
): FlattenedInterval[] {
  if (codeLength <= 0 || functions.length === 0) {
    return [];
  }

  const ranges: IndexedRange[] = [];
  const boundarySet = new Set<number>();
  let order = 0;

  for (const fn of functions) {
    for (const r of fn.ranges) {
      const start = Math.max(0, Math.min(codeLength, r.startOffset - wrapperLength));
      const end = Math.max(0, Math.min(codeLength, r.endOffset - wrapperLength));
      if (end > start) {
        ranges.push({
          start,
          end,
          count: r.count,
          span: end - start,
          order: order++,
        });
        boundarySet.add(start);
        boundarySet.add(end);
      }
    }
  }

  if (ranges.length === 0) {
    return [];
  }

  if (ranges.length === 1) {
    return [{ start: ranges[0].start, end: ranges[0].end, count: ranges[0].count }];
  }

  const points = Array.from(boundarySet).sort((a, b) => a - b);
  const opens = [...ranges].sort((a, b) => a.start - b.start);
  let openIdx = 0;
  const active: IndexedRange[] = [];
  const result: FlattenedInterval[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const segStart = points[i];
    const segEnd = points[i + 1];

    while (openIdx < opens.length && opens[openIdx].start <= segStart) {
      if (opens[openIdx].end > segStart) {
        active.push(opens[openIdx]);
      }
      openIdx++;
    }

    // Prune ranges that ended at or before segStart and pick the innermost active range
    let best: IndexedRange | null = null;
    for (let j = active.length - 1; j >= 0; j--) {
      const candidate = active[j];
      if (candidate.end <= segStart) {
        active.splice(j, 1);
        continue;
      }
      if (
        !best ||
        candidate.span < best.span ||
        (candidate.span === best.span && candidate.order > best.order)
      ) {
        best = candidate;
      }
    }

    if (best) {
      const prev = result[result.length - 1];
      if (prev && prev.end === segStart && prev.count === best.count) {
        prev.end = segEnd;
      } else {
        result.push({ start: segStart, end: segEnd, count: best.count });
      }
    }
  }

  return result;
}

/**
 * Computes 0-based UTF-16 start offsets for every line in a source string.
 *
 * @param code - Source text.
 * @returns Array of line start offsets (length equals line count).
 */
export function computeLineStartOffsets(code: string): number[] {
  const offsets: number[] = [0];
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) {
      offsets.push(i + 1);
    }
  }
  return offsets;
}

/**
 * Returns the maximum execution count among flattened intervals overlapping `[start, end)`.
 *
 * @param intervals - Sorted disjoint intervals from `flattenV8Ranges`.
 * @param start - Interval start offset (inclusive).
 * @param end - Interval end offset (exclusive).
 * @returns Maximum hit count overlapping `[start, end)`, or `0` when uncovered.
 */
function maxHitCountInSpan(
  intervals: readonly FlattenedInterval[],
  start: number,
  end: number
): number {
  if (intervals.length === 0 || end <= start) return 0;

  // Binary search for the first interval whose end > start
  let lo = 0;
  let hi = intervals.length - 1;
  let first = intervals.length;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (intervals[mid].end > start) {
      first = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  let maxCount = 0;
  for (let i = first; i < intervals.length && intervals[i].start < end; i++) {
    if (intervals[i].count > maxCount) {
      maxCount = intervals[i].count;
    }
  }
  return maxCount;
}

/**
 * Computes a set of 1-based line numbers that are non-executable (blank lines,
 * comments, lone braces/delimiters, or TypeScript type-only declarations).
 *
 * @param sourceCode - Original source code text.
 * @param isTypeScript - Whether TypeScript type-only blocks (`interface`, `type`) should be ignored.
 * @returns Set of 1-based line numbers to exclude from executable line counts.
 */
export function findNonExecutableLines(sourceCode: string, isTypeScript: boolean): Set<number> {
  const skipped = new Set<number>();
  const lines = sourceCode.split(/\r?\n/);
  let inBlockComment = false;
  let inTypeBlockDepth = 0;
  let pendingTypeAliasSemi = false;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const raw = lines[i];
    const trimmed = raw.trim();

    if (inBlockComment) {
      skipped.add(lineNum);
      if (trimmed.includes('*/')) {
        inBlockComment = false;
      }
      continue;
    }

    if (isTypeScript && inTypeBlockDepth > 0) {
      skipped.add(lineNum);
      for (const ch of trimmed) {
        if (ch === '{') inTypeBlockDepth++;
        else if (ch === '}') inTypeBlockDepth--;
      }
      if (inTypeBlockDepth < 0) inTypeBlockDepth = 0;
      continue;
    }

    if (isTypeScript && pendingTypeAliasSemi) {
      skipped.add(lineNum);
      if (trimmed.endsWith(';')) {
        pendingTypeAliasSemi = false;
      }
      continue;
    }

    if (!trimmed) {
      skipped.add(lineNum);
      continue;
    }

    if (trimmed.startsWith('#!')) {
      skipped.add(lineNum);
      continue;
    }

    if (trimmed.startsWith('//')) {
      skipped.add(lineNum);
      continue;
    }

    if (trimmed.startsWith('/*')) {
      skipped.add(lineNum);
      if (!trimmed.includes('*/')) {
        inBlockComment = true;
      }
      continue;
    }

    // Single-line JSX comments `{/* ... */}`
    if (trimmed.startsWith('{/*') && trimmed.endsWith('*/}')) {
      skipped.add(lineNum);
      continue;
    }

    // Lone structural delimiters (e.g. `}`, `};`, `});`, `{`, `)`, `]`)
    if (/^[{}()[\];,]+$/.test(trimmed)) {
      skipped.add(lineNum);
      continue;
    }

    if (isTypeScript) {
      if (/^(?:export\s+)?import\s+type\b/.test(trimmed) || /^import\s+type\b/.test(trimmed)) {
        skipped.add(lineNum);
        continue;
      }

      if (/^(?:export\s+(?:declare\s+)?)?interface\s+\w+/.test(trimmed)) {
        skipped.add(lineNum);
        let depth = 0;
        for (const ch of trimmed) {
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
        }
        if (depth > 0) inTypeBlockDepth = depth;
        continue;
      }

      if (/^(?:export\s+(?:declare\s+)?)?type\s+\w+[^=]*=/.test(trimmed)) {
        skipped.add(lineNum);
        let depth = 0;
        for (const ch of trimmed) {
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
        }
        if (depth > 0) {
          inTypeBlockDepth = depth;
        } else if (!trimmed.endsWith(';') && trimmed.endsWith('|')) {
          pendingTypeAliasSemi = true;
        }
        continue;
      }
    }
  }

  return skipped;
}

/**
 * Resolves a script URL into a readable local filesystem path when possible.
 *
 * @param scriptUrl - Script URL or path.
 * @returns Local filesystem path, or `null` for non-filesystem URLs.
 */
function toLocalFilePath(scriptUrl: string): string | null {
  const clean = stripUrlQueryAndHash(scriptUrl);
  if (clean.startsWith('file://')) {
    try {
      return fileURLToPath(clean);
    } catch {
      return null;
    }
  }
  if (path.isAbsolute(clean)) {
    return clean;
  }
  return null;
}

/**
 * Checks whether a raw V8 script URL represents an internal/virtual module that should
 * be skipped by default when no custom `entryFilter` excludes it.
 *
 * @param url - Raw V8 script URL.
 * @returns `true` if the script is a built-in/virtual module.
 */
function isInternalScriptUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('node:')) return true;
  if (url.includes('/@vite/client') || url.includes('/@id/@vitest/')) return true;
  if (url.includes('/node_modules/') || url.includes('\\node_modules\\')) return true;
  return false;
}

/**
 * Checks whether a normalized POSIX relative `filePath` passes `include` and `exclude` globs.
 *
 * @param relPath - Normalized POSIX relative path.
 * @param include - Optional include globs.
 * @param exclude - Exclude globs.
 * @returns `true` when the path should be kept in the coverage report.
 */
export function matchesCoverageGlobs(
  relPath: string,
  include?: readonly string[],
  exclude: readonly string[] = DEFAULT_EXCLUDE_GLOBS
): boolean {
  for (const pattern of exclude) {
    if (path.matchesGlob(relPath, pattern)) {
      return false;
    }
  }
  if (include && include.length > 0) {
    return include.some((pattern) => path.matchesGlob(relPath, pattern));
  }
  return true;
}

/**
 * Computes `CoverageMetrics` from a per-file `lineHits` map.
 *
 * @param lineHits - Mapping of 1-based line number string to hit count.
 * @returns Populated `CoverageMetrics` summary.
 */
export function computeFileMetricsFromLineHits(
  lineHits: Readonly<Record<string, number>>
): CoverageMetrics {
  const counts = Object.values(lineHits);
  const linesTotal = counts.length;
  let linesCovered = 0;
  for (const hits of counts) {
    if (hits > 0) linesCovered++;
  }
  const linesPct = computeCoveragePct(linesCovered, linesTotal);
  return {
    linesTotal,
    linesCovered,
    linesPct,
    statementsTotal: linesTotal,
    statementsCovered: linesCovered,
    statementsPct: linesPct,
  };
}

/**
 * Aggregates per-file `CoverageMetrics` into an overall report summary.
 *
 * @param files - Covered file entries.
 * @returns Aggregated `CoverageMetrics` for the entire report.
 */
export function summarizeCoverageFiles(files: readonly CoverageFilePayload[]): CoverageMetrics {
  let linesTotal = 0;
  let linesCovered = 0;
  let statementsTotal = 0;
  let statementsCovered = 0;
  let hasFunctions = false;
  let functionsTotal = 0;
  let functionsCovered = 0;
  let hasBranches = false;
  let branchesTotal = 0;
  let branchesCovered = 0;

  for (const file of files) {
    linesTotal += file.summary.linesTotal;
    linesCovered += file.summary.linesCovered;
    statementsTotal += file.summary.statementsTotal;
    statementsCovered += file.summary.statementsCovered;
    if (file.summary.functionsTotal != null) {
      hasFunctions = true;
      functionsTotal += file.summary.functionsTotal;
      functionsCovered += file.summary.functionsCovered ?? 0;
    }
    if (file.summary.branchesTotal != null) {
      hasBranches = true;
      branchesTotal += file.summary.branchesTotal;
      branchesCovered += file.summary.branchesCovered ?? 0;
    }
  }

  const summary: CoverageMetrics = {
    linesTotal,
    linesCovered,
    linesPct: computeCoveragePct(linesCovered, linesTotal),
    statementsTotal,
    statementsCovered,
    statementsPct: computeCoveragePct(statementsCovered, statementsTotal),
  };

  if (hasFunctions) {
    summary.functionsTotal = functionsTotal;
    summary.functionsCovered = functionsCovered;
    summary.functionsPct = computeCoveragePct(functionsCovered, functionsTotal);
  }
  if (hasBranches) {
    summary.branchesTotal = branchesTotal;
    summary.branchesCovered = branchesCovered;
    summary.branchesPct = computeCoveragePct(branchesCovered, branchesTotal);
  }

  return summary;
}

export { evaluateCoverageThresholds };

/**
 * Converts a resolved filesystem path or relative path into a validated POSIX relative
 * path under `rootDir`, returning `null` if outside `rootDir` or invalid.
 *
 * @param candidatePath - Filesystem or relative path.
 * @param rootDir - Project root directory.
 * @returns Validated POSIX relative path, or `null` if invalid/external.
 */
function toRelativeCoveragePath(candidatePath: string, rootDir: string): string | null {
  const clean = stripUrlQueryAndHash(candidatePath);
  const abs = path.isAbsolute(clean) ? clean : path.resolve(rootDir, clean);
  const rel = path.relative(rootDir, abs);
  return normalizeCoverageFilePath(rel);
}

/**
 * Adjusts the start offset of a generated line's leading code so `export [default]`
 * prefixes before `function` or `class` declarations do not falsely mark uncalled
 * declarations as executed due to module load.
 *
 * @param lineText - Single line of generated code.
 * @param lineStartOffset - UTF-16 offset of the start of `lineText`.
 * @returns Adjusted UTF-16 start offset for hit-count lookup.
 */
function adjustLineCodeStartOffset(lineText: string, lineStartOffset: number): number {
  let codeStartOffset = lineStartOffset + (lineText.length - lineText.trimStart().length);
  const exportFnMatch = lineText.match(
    /^(\s*export\s+(?:default\s+)?)(?=(?:async\s+)?function\b|class\b)/
  );
  if (exportFnMatch) {
    codeStartOffset = lineStartOffset + exportFnMatch[1].length;
  }
  return codeStartOffset;
}

/**
 * Computes direct (non-sourcemap) line hits from generated V8 intervals.
 *
 * @param code - Script source text.
 * @param intervals - Flattened V8 execution intervals.
 * @param isTypeScript - Whether to ignore TypeScript type-only declarations.
 * @returns Mapping of 1-based line number string to hit count.
 */
function mapGeneratedLinesDirect(
  code: string,
  intervals: readonly FlattenedInterval[],
  isTypeScript: boolean
): Record<string, number> {
  const lineOffsets = computeLineStartOffsets(code);
  const skippedLines = findNonExecutableLines(code, isTypeScript);
  const lines = code.split(/\r?\n/);
  const lineHits: Record<string, number> = {};

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    if (skippedLines.has(lineNum)) continue;

    const lineStart = lineOffsets[idx];
    const lineText = lines[idx];
    const codeStartOffset = adjustLineCodeStartOffset(lineText, lineStart);
    const trimmedEndOffset = lineStart + lineText.trimEnd().length;
    const spanEnd = Math.max(codeStartOffset + 1, trimmedEndOffset);
    lineHits[String(lineNum)] = maxHitCountInSpan(intervals, codeStartOffset, spanEnd);
  }

  return lineHits;
}

/**
 * Result of `collectV8Coverage` including the canonical payload and optional source text map.
 */
export interface CollectV8CoverageResult {
  report: CoverageReportPayload;
  sourceContents: Map<string, string>;
}

/**
 * Converts raw V8 `ScriptCoverage` entries into a canonical `CoverageReportPayload`
 * without Istanbul dependencies.
 *
 * Applies `entryFilter`, resolves inline/external/`findSourceMap` source maps, decodes
 * VLQ mappings, aggregates V8 byte ranges into `lineHits`, applies `sourceFilter` and
 * `include`/`exclude` globs, and computes summary metrics and threshold checks.
 *
 * @param options - Collection, filtering, source-map, and threshold options.
 * @returns Canonical `CoverageReportPayload` plus resolved original source contents.
 */
export async function collectV8CoverageWithSources(
  options: CollectV8CoverageOptions
): Promise<CollectV8CoverageResult> {
  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const exclude = options.exclude ?? DEFAULT_EXCLUDE_GLOBS;
  const include = options.include;

  const aggregatedLineHits = new Map<string, Map<string, number>>();
  const sourceContents = new Map<string, string>();
  const decodedMapCache = new Map<string, DecodedMappingSegment[][]>();
  const skippedLinesCache = new Map<string, Set<number>>();

  const recordFileHits = (
    relPath: string,
    hits: Record<string, number>,
    content?: string
  ): void => {
    let fileMap = aggregatedLineHits.get(relPath);
    if (!fileMap) {
      fileMap = new Map<string, number>();
      aggregatedLineHits.set(relPath, fileMap);
    }
    for (const [lineKey, count] of Object.entries(hits)) {
      fileMap.set(lineKey, (fileMap.get(lineKey) ?? 0) + count);
    }
    if (content !== undefined && !sourceContents.has(relPath)) {
      sourceContents.set(relPath, content);
    }
  };

  for (const entry of options.entries) {
    if (options.entryFilter) {
      if (!options.entryFilter(entry)) continue;
    } else if (isInternalScriptUrl(entry.url)) {
      continue;
    }

    let generatedCode = entry.source;
    let explicitMap = entry.sourceMap ?? null;

    if (options.sourceResolver) {
      const resolved = await options.sourceResolver(entry.url);
      if (resolved) {
        if (resolved.code !== undefined) generatedCode = resolved.code;
        if (resolved.map !== undefined) explicitMap = resolved.map;
      }
    }

    const localScriptPath = toLocalFilePath(entry.url);
    if (generatedCode === undefined && localScriptPath && fs.existsSync(localScriptPath)) {
      try {
        generatedCode = fs.readFileSync(localScriptPath, 'utf8');
      } catch {
        continue;
      }
    }

    if (generatedCode === undefined) {
      continue;
    }

    const intervals = flattenV8Ranges(
      entry.functions,
      generatedCode.length,
      entry.startOffset ?? 0
    );
    const sourceMap = resolveSourceMap(entry.url, generatedCode, explicitMap, rootDir);

    if (sourceMap) {
      let decodedLines = decodedMapCache.get(sourceMap.mappings);
      if (!decodedLines) {
        decodedLines = decodeSourceMapMappings(sourceMap.mappings);
        decodedMapCache.set(sourceMap.mappings, decodedLines);
      }
      const genLineOffsets = computeLineStartOffsets(generatedCode);
      const genLines = generatedCode.split(/\r?\n/);

      // Group hit counts by sourceIndex -> origLine1
      const perSourceHits = new Map<number, Map<number, number>>();

      for (let genLineIdx = 0; genLineIdx < decodedLines.length; genLineIdx++) {
        const segments = decodedLines[genLineIdx];
        if (!segments || segments.length === 0) continue;
        const lineStartOffset = genLineOffsets[genLineIdx];
        if (lineStartOffset === undefined) continue;
        const genLineText = genLines[genLineIdx] ?? '';
        const genLineLen = genLineText.length;
        const adjustedLineStart = adjustLineCodeStartOffset(genLineText, lineStartOffset);

        for (let s = 0; s < segments.length; s++) {
          const seg = segments[s];
          const nextSeg = segments[s + 1];
          const rawSegStart = lineStartOffset + seg.genCol;
          const segStart =
            s === 0 && rawSegStart < adjustedLineStart ? adjustedLineStart : rawSegStart;
          const segEnd = nextSeg
            ? lineStartOffset + nextSeg.genCol
            : lineStartOffset + Math.max(seg.genCol + 1, genLineLen);

          const hitCount = maxHitCountInSpan(intervals, segStart, Math.max(segStart + 1, segEnd));
          let lineMap = perSourceHits.get(seg.sourceIndex);
          if (!lineMap) {
            lineMap = new Map<number, number>();
            perSourceHits.set(seg.sourceIndex, lineMap);
          }
          const origLine1 = seg.origLine + 1;
          const prev = lineMap.get(origLine1);
          if (prev === undefined || hitCount > prev) {
            lineMap.set(origLine1, hitCount);
          }
        }
      }

      for (const [sourceIndex, lineMap] of perSourceHits.entries()) {
        const rawSource = sourceMap.sources[sourceIndex];
        if (!rawSource) continue;

        const resolvedSourcePath = resolveMappedSourcePath(
          rawSource,
          sourceMap.sourceRoot,
          entry.url,
          rootDir
        );

        if (options.sourceFilter && !options.sourceFilter(resolvedSourcePath)) {
          continue;
        }

        const relPath = toRelativeCoveragePath(resolvedSourcePath, rootDir);
        if (!relPath || !matchesCoverageGlobs(relPath, include, exclude)) {
          continue;
        }

        let origContent =
          sourceContents.get(relPath) ?? sourceMap.sourcesContent?.[sourceIndex] ?? undefined;
        if (origContent === undefined && fs.existsSync(resolvedSourcePath)) {
          try {
            origContent = fs.readFileSync(resolvedSourcePath, 'utf8');
          } catch {
            /* optional original content */
          }
        }

        let skipped = skippedLinesCache.get(relPath);
        if (!skipped) {
          const isTs = /\.(?:ts|tsx|mts|cts)$/i.test(relPath);
          skipped = origContent ? findNonExecutableLines(origContent, isTs) : new Set<number>();
          skippedLinesCache.set(relPath, skipped);
        }

        const hitsRecord: Record<string, number> = {};
        const sortedLineNums = Array.from(lineMap.keys()).sort((a, b) => a - b);
        for (const lineNum of sortedLineNums) {
          if (skipped.has(lineNum)) continue;
          hitsRecord[String(lineNum)] = lineMap.get(lineNum) ?? 0;
        }

        recordFileHits(relPath, hitsRecord, origContent);
      }
    } else {
      const targetPath = localScriptPath ?? stripUrlQueryAndHash(entry.url);
      if (options.sourceFilter && !options.sourceFilter(targetPath)) {
        continue;
      }

      const relPath = toRelativeCoveragePath(targetPath, rootDir);
      if (!relPath || !matchesCoverageGlobs(relPath, include, exclude)) {
        continue;
      }

      const isTs = /\.(?:ts|tsx|mts|cts)$/i.test(relPath);
      const hitsRecord = mapGeneratedLinesDirect(generatedCode, intervals, isTs);
      recordFileHits(relPath, hitsRecord, generatedCode);
    }
  }

  const files: CoverageFilePayload[] = Array.from(aggregatedLineHits.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([filePath, hitsMap]) => {
      const lineHits: Record<string, number> = {};
      const sortedKeys = Array.from(hitsMap.keys()).sort((a, b) => Number(a) - Number(b));
      for (const k of sortedKeys) {
        lineHits[k] = hitsMap.get(k) ?? 0;
      }
      return {
        filePath,
        summary: computeFileMetricsFromLineHits(lineHits),
        lineHits,
      };
    });

  const summary = summarizeCoverageFiles(files);
  const thresholds = options.thresholds ?? null;
  const thresholdPassed = evaluateCoverageThresholds(summary, thresholds);

  return {
    report: {
      schemaVersion: 1,
      ...(options.runner ? { runner: options.runner } : {}),
      generatedAt: options.generatedAt ?? new Date().toISOString(),
      summary,
      thresholds,
      thresholdPassed,
      files,
    },
    sourceContents,
  };
}

/**
 * Converts raw V8 `ScriptCoverage` entries into a canonical `CoverageReportPayload`.
 *
 * @param options - Collection, filtering, source-map, and threshold options.
 * @returns Canonical `CoverageReportPayload`.
 */
export async function collectV8Coverage(
  options: CollectV8CoverageOptions
): Promise<CoverageReportPayload> {
  const { report } = await collectV8CoverageWithSources(options);
  return report;
}
