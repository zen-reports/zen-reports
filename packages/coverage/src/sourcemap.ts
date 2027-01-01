import * as fs from 'node:fs';
import { findSourceMap } from 'node:module';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPathContained } from '@zen-reports/zen-core';
import type { RawSourceMap } from './types.js';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_CHARS.length; i++) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

/**
 * Single decoded source map segment on a generated line.
 */
export interface DecodedMappingSegment {
  genCol: number;
  sourceIndex: number;
  origLine: number;
  origCol: number;
}

/**
 * Decodes a single Base64 VLQ string into an array of signed integers.
 *
 * @param input - Base64 VLQ encoded segment string.
 * @returns Array of decoded signed integer deltas.
 */
export function decodeVlq(input: string): number[] {
  const result: number[] = [];
  let shift = 0;
  let value = 0;

  for (let i = 0; i < input.length; i++) {
    const charCode = input.charCodeAt(i);
    const digit = charCode < 128 ? BASE64_LOOKUP[charCode] : -1;
    if (digit === -1) {
      throw new Error(`Invalid Base64 VLQ character "${input[i]}" at index ${i}`);
    }

    const continuation = (digit & 32) !== 0;
    value += (digit & 31) << shift;

    if (continuation) {
      shift += 5;
    } else {
      const isNegative = (value & 1) === 1;
      const magnitude = value >>> 1;
      result.push(isNegative ? -magnitude : magnitude);
      value = 0;
      shift = 0;
    }
  }

  return result;
}

/**
 * Decodes a v3 source map `mappings` string into per-line sorted segments.
 *
 * Only segments with at least 4 fields (`genCol, sourceIndex, origLine, origCol`)
 * are retained, since 1-field segments carry no original source location.
 *
 * @param mappings - Source map `mappings` string.
 * @returns Array indexed by 0-based generated line containing decoded segments.
 */
export function decodeSourceMapMappings(mappings: string): DecodedMappingSegment[][] {
  if (!mappings) {
    return [];
  }

  const lines = mappings.split(';');
  const decoded: DecodedMappingSegment[][] = new Array(lines.length);

  let prevSourceIndex = 0;
  let prevOrigLine = 0;
  let prevOrigCol = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineStr = lines[lineIdx];
    const lineSegments: DecodedMappingSegment[] = [];
    if (lineStr) {
      let prevGenCol = 0;
      const rawSegments = lineStr.split(',');

      for (const rawSeg of rawSegments) {
        if (!rawSeg) continue;
        const fields = decodeVlq(rawSeg);
        if (fields.length === 0) continue;

        prevGenCol += fields[0];
        if (fields.length >= 4) {
          prevSourceIndex += fields[1];
          prevOrigLine += fields[2];
          prevOrigCol += fields[3];

          lineSegments.push({
            genCol: prevGenCol,
            sourceIndex: prevSourceIndex,
            origLine: prevOrigLine,
            origCol: prevOrigCol,
          });
        }
      }
    }
    decoded[lineIdx] = lineSegments;
  }

  return decoded;
}

/**
 * Extracts the trailing `sourceMappingURL` directive from generated JS source text.
 *
 * Scans backwards from the final `sourceMappingURL=` occurrence to avoid O(n) regex
 * backtracking on large inline source maps.
 *
 * @param code - Generated JavaScript source text.
 * @returns Extracted sourceMappingURL value, or `null` when absent.
 */
export function extractSourceMappingUrl(code: string): string | null {
  const marker = 'sourceMappingURL=';
  const idx = code.lastIndexOf(marker);
  if (idx < 0) return null;

  const lineStart = Math.max(code.lastIndexOf('\n', idx), code.lastIndexOf('\r', idx)) + 1;
  const prefix = code.slice(lineStart, idx).trim();
  if (prefix !== '//#' && prefix !== '//@') {
    return null;
  }

  const valueStart = idx + marker.length;
  let lineEnd = code.indexOf('\n', valueStart);
  if (lineEnd < 0) lineEnd = code.length;
  const rawValue = code.slice(valueStart, lineEnd).replace(/\r$/, '').trim();
  return rawValue || null;
}

/**
 * Decodes an inline `data:` source map URI or reads a local `.map` file from disk.
 *
 * @param mappingUrl - Raw `sourceMappingURL` string.
 * @param scriptUrl - Script URL or path used to resolve relative `.map` file paths.
 * @returns Parsed `RawSourceMap`, or `null` if decoding or loading fails.
 */
function loadSourceMapFromUrl(
  mappingUrl: string,
  scriptUrl: string,
  rootDir?: string
): RawSourceMap | null {
  try {
    if (mappingUrl.startsWith('data:')) {
      const commaIdx = mappingUrl.indexOf(',');
      if (commaIdx < 0) return null;
      const meta = mappingUrl.slice(5, commaIdx).toLowerCase();
      const body = mappingUrl.slice(commaIdx + 1);
      if (!meta.includes('application/json')) {
        return null;
      }
      const jsonText = meta.includes(';base64')
        ? Buffer.from(body, 'base64').toString('utf8')
        : decodeURIComponent(body);
      const parsed = JSON.parse(jsonText) as RawSourceMap;
      return parsed && typeof parsed.mappings === 'string' && Array.isArray(parsed.sources)
        ? parsed
        : null;
    }

    let scriptPath: string | null = null;
    if (scriptUrl.startsWith('file://')) {
      scriptPath = fileURLToPath(scriptUrl);
    } else if (path.isAbsolute(scriptUrl)) {
      scriptPath = scriptUrl;
    }

    if (!scriptPath || mappingUrl.includes('\0')) {
      return null;
    }

    const mapPath = path.resolve(path.dirname(scriptPath), mappingUrl);
    if (!fs.existsSync(mapPath)) {
      return null;
    }

    if (rootDir) {
      const realRoot = fs.realpathSync(rootDir);
      const realScript = fs.existsSync(scriptPath) ? fs.realpathSync(scriptPath) : null;
      const realMap = fs.realpathSync(mapPath);
      if (realScript && isPathContained(realScript, realRoot, path.sep)) {
        if (!isPathContained(realMap, realRoot, path.sep)) {
          return null;
        }
      }
    }

    const parsed = JSON.parse(fs.readFileSync(mapPath, 'utf8')) as RawSourceMap;
    return parsed && typeof parsed.mappings === 'string' && Array.isArray(parsed.sources)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/**
 * Resolves a v3 `RawSourceMap` for a V8 script entry using explicit maps, inline/external
 * `sourceMappingURL` directives, or Node's built-in `findSourceMap`.
 *
 * @param scriptUrl - Script URL or filesystem path.
 * @param generatedCode - Generated script source code.
 * @param explicitMap - Optional source map already provided by a bundler/transform step.
 * @param rootDir - Optional project root directory used to constrain relative `.map` lookups.
 * @returns Resolved `RawSourceMap`, or `null` when no source map applies.
 */
export function resolveSourceMap(
  scriptUrl: string,
  generatedCode: string,
  explicitMap?: RawSourceMap | null,
  rootDir?: string
): RawSourceMap | null {
  if (
    explicitMap &&
    typeof explicitMap.mappings === 'string' &&
    Array.isArray(explicitMap.sources)
  ) {
    return explicitMap;
  }

  const mappingUrl = extractSourceMappingUrl(generatedCode);
  if (mappingUrl) {
    const loaded = loadSourceMapFromUrl(mappingUrl, scriptUrl, rootDir);
    if (loaded) return loaded;
  }

  try {
    const found = findSourceMap(scriptUrl);
    if (found?.payload && Array.isArray(found.payload.sources)) {
      return found.payload as unknown as RawSourceMap;
    }
    if (scriptUrl.startsWith('file://')) {
      const foundByPath = findSourceMap(fileURLToPath(scriptUrl));
      if (foundByPath?.payload && Array.isArray(foundByPath.payload.sources)) {
        return foundByPath.payload as unknown as RawSourceMap;
      }
    }
  } catch {
    /* ignore lookup errors for non-file/synthetic URLs */
  }

  return null;
}

/**
 * Strips query string and hash fragments from a URL or file path.
 *
 * @param raw - Raw URL or path string.
 * @returns Cleaned URL or path without `?query` or `#hash`.
 */
export function stripUrlQueryAndHash(raw: string): string {
  const queryIdx = raw.indexOf('?');
  const hashIdx = raw.indexOf('#');
  const cut =
    queryIdx >= 0 && hashIdx >= 0
      ? Math.min(queryIdx, hashIdx)
      : queryIdx >= 0
        ? queryIdx
        : hashIdx;
  return cut >= 0 ? raw.slice(0, cut) : raw;
}

/**
 * Resolves a source entry from a source map into a local filesystem path (or POSIX path
 * relative to `rootDir`) suitable for `sourceFilter` and relative path normalization.
 *
 * @param rawSource - Source path entry from `sourceMap.sources`.
 * @param sourceRoot - Optional `sourceMap.sourceRoot`.
 * @param scriptUrl - Originating script URL.
 * @param rootDir - Project root directory.
 * @returns Resolved filesystem path or cleaned source identifier.
 */
export function resolveMappedSourcePath(
  rawSource: string,
  sourceRoot: string | undefined,
  scriptUrl: string,
  rootDir: string
): string {
  let combined = stripUrlQueryAndHash(rawSource);
  if (sourceRoot && !combined.startsWith('file://') && !path.isAbsolute(combined)) {
    const cleanRoot = stripUrlQueryAndHash(sourceRoot);
    if (cleanRoot.startsWith('file://') || /^https?:\/\//.test(cleanRoot)) {
      combined = new URL(combined, cleanRoot.endsWith('/') ? cleanRoot : `${cleanRoot}/`).href;
    } else {
      combined = path.posix.join(cleanRoot.replace(/\\/g, '/'), combined);
    }
  }

  if (combined.startsWith('file://')) {
    try {
      return fileURLToPath(combined);
    } catch {
      return combined.slice('file://'.length);
    }
  }

  if (combined.startsWith('/@fs/')) {
    return combined.slice('/@fs'.length);
  }

  if (/^https?:\/\//.test(combined)) {
    try {
      const parsed = new URL(combined);
      const rel = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
      return path.resolve(rootDir, rel);
    } catch {
      return combined;
    }
  }

  if (path.isAbsolute(combined)) {
    return combined;
  }

  if (scriptUrl.startsWith('file://')) {
    try {
      return path.resolve(path.dirname(fileURLToPath(scriptUrl)), combined);
    } catch {
      /* fall through */
    }
  } else if (path.isAbsolute(scriptUrl)) {
    return path.resolve(path.dirname(stripUrlQueryAndHash(scriptUrl)), combined);
  } else if (/^https?:\/\//.test(scriptUrl)) {
    const fromRoot = path.resolve(rootDir, combined);
    if (fs.existsSync(fromRoot)) {
      return fromRoot;
    }
    try {
      const parsed = new URL(combined, scriptUrl);
      const rel = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
      return path.resolve(rootDir, rel);
    } catch {
      /* fall through */
    }
  }

  return path.resolve(rootDir, combined);
}
