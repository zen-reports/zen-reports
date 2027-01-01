import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  normalizeCoverageFilePath,
  type CoverageConfig,
  type CoverageReportPayload,
} from '@zen-reports/zen-core';
import { isPathInsideCwd } from '../config/outputDir.js';

/**
 * Validates and parses a JSON file on disk as a canonical `CoverageReportPayload`.
 *
 * Ensures `schemaVersion === 1`, `summary` is a plain object, and every file entry
 * carries a valid, traversal-free POSIX relative `filePath`.
 *
 * @param filePath - Path to the candidate `coverage-final.json` file.
 * @returns Parsed `CoverageReportPayload`, or `null` when missing, malformed, or unsafe.
 */
export function readCoverageReportFile(filePath: string): CoverageReportPayload | null {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (
      obj.schemaVersion !== 1 ||
      typeof obj.summary !== 'object' ||
      obj.summary === null ||
      Array.isArray(obj.summary) ||
      !Array.isArray(obj.files)
    ) {
      return null;
    }

    for (const fileEntry of obj.files) {
      if (typeof fileEntry !== 'object' || fileEntry === null || Array.isArray(fileEntry)) {
        return null;
      }
      const entry = fileEntry as Record<string, unknown>;
      if (
        typeof entry.filePath !== 'string' ||
        !normalizeCoverageFilePath(entry.filePath) ||
        typeof entry.summary !== 'object' ||
        entry.summary === null ||
        Array.isArray(entry.summary)
      ) {
        return null;
      }
    }

    return parsed as CoverageReportPayload;
  } catch {
    return null;
  }
}

/**
 * Discovers and reads a canonical `CoverageReportPayload` from configured paths
 * contained within `cwd`.
 *
 * Checks `coverage.reportPath` first (not gated by `minMtimeMs` since it is an explicit
 * pre-existing report path), then `<coverage.outputDir>/coverage-final.json`, then
 * runner-appropriate defaults (`coverage-e2e` first for Playwright, `coverage` first
 * for Vitest) and `<reportOutputDir>/coverage/coverage-final.json`. When `minMtimeMs` is
 * supplied, auto-discovered files older than `minMtimeMs` are ignored so stale coverage
 * from a previous run is never recorded for the current run.
 *
 * @param coverageConfig - Resolved `coverage` reporter configuration.
 * @param cwd - Current working directory.
 * @param reportOutputDir - Resolved Zen report output directory.
 * @param runner - Optional runner hint to prioritize its default coverage directory.
 * @param minMtimeMs - Optional run start epoch ms used to reject stale auto-discovered reports.
 * @returns Parsed `CoverageReportPayload` if found, otherwise `null`.
 */
export function resolvePostRunCoveragePayload(
  coverageConfig: CoverageConfig | undefined,
  cwd: string,
  reportOutputDir: string,
  runner?: 'playwright' | 'vitest',
  minMtimeMs?: number
): CoverageReportPayload | null {
  if (!coverageConfig?.enabled) {
    return null;
  }

  if (coverageConfig.reportPath && isPathInsideCwd(coverageConfig.reportPath, cwd)) {
    const explicitPayload = readCoverageReportFile(path.resolve(cwd, coverageConfig.reportPath));
    if (explicitPayload) {
      return explicitPayload;
    }
  }

  const autoCandidates: string[] = [];
  if (coverageConfig.outputDir && isPathInsideCwd(coverageConfig.outputDir, cwd)) {
    autoCandidates.push(path.resolve(cwd, coverageConfig.outputDir, 'coverage-final.json'));
  }

  if (runner === 'playwright') {
    autoCandidates.push(path.resolve(cwd, 'coverage-e2e', 'coverage-final.json'));
  } else if (runner === 'vitest') {
    autoCandidates.push(path.resolve(cwd, 'coverage', 'coverage-final.json'));
  } else {
    autoCandidates.push(
      path.resolve(cwd, 'coverage', 'coverage-final.json'),
      path.resolve(cwd, 'coverage-e2e', 'coverage-final.json')
    );
  }

  autoCandidates.push(path.resolve(cwd, reportOutputDir, 'coverage', 'coverage-final.json'));

  for (const candidate of autoCandidates) {
    if (!fs.existsSync(candidate)) continue;
    if (minMtimeMs !== undefined) {
      try {
        const stat = fs.statSync(candidate);
        if (stat.mtimeMs < minMtimeMs) {
          continue;
        }
      } catch {
        continue;
      }
    }
    const payload = readCoverageReportFile(candidate);
    if (payload) {
      return payload;
    }
  }
  return null;
}
