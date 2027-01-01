import type {
  CoverageConfig,
  CoverageFormat,
  CoverageThresholdConfig,
} from '@zen-reports/zen-core';
import { isPathInsideCwd } from './outputDir.js';

const VALID_COVERAGE_FORMATS = new Set<CoverageFormat>(['cli', 'markdown', 'html', 'json']);
const THRESHOLD_KEYS = ['lines', 'statements', 'functions', 'branches'] as const;

/**
 * Result of resolving the raw `coverage` reporter option.
 */
export interface CoverageResolution {
  /** Normalized coverage configuration, or `undefined` when unset/invalid. */
  coverage?: CoverageConfig;
  /** Non-fatal warnings recorded during validation. */
  warnings: string[];
}

/**
 * Normalizes a string array option (`include` / `exclude`), emitting a warning on invalid entries.
 *
 * @param raw - Raw config value.
 * @param key - Option name for diagnostic messages.
 * @param warnings - Warning collector array.
 * @returns Validated string array or `undefined`.
 */
function parseStringList(raw: unknown, key: string, warnings: string[]): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    warnings.push(`Invalid coverage.${key} "${String(raw)}" (expected string[]). Ignoring.`);
    return undefined;
  }
  const valid = raw.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0
  );
  if (valid.length !== raw.length) {
    warnings.push(`Ignored non-string or empty entries in coverage.${key}.`);
  }
  return valid.length > 0 ? valid : undefined;
}

/**
 * Resolves the raw `coverage` reporter option into a validated `CoverageConfig`.
 *
 * @param rawCoverage - Raw `coverage` value from `zen.config.*` or inline reporter options.
 * @param cwd - Project root directory used to enforce path containment on `outputDir` and `reportPath`.
 * @returns Normalized `CoverageConfig` and any non-fatal warnings.
 */
export function resolveCoverageOptions(
  rawCoverage: unknown,
  cwd: string = process.cwd()
): CoverageResolution {
  const warnings: string[] = [];

  if (rawCoverage === undefined) {
    return { coverage: undefined, warnings };
  }

  if (typeof rawCoverage === 'boolean') {
    return { coverage: { enabled: rawCoverage }, warnings };
  }

  if (typeof rawCoverage !== 'object' || rawCoverage === null || Array.isArray(rawCoverage)) {
    warnings.push(
      `Invalid coverage configuration "${String(rawCoverage)}" (expected object or boolean).`
    );
    return { coverage: undefined, warnings };
  }

  const obj = rawCoverage as Record<string, unknown>;
  const resolved: CoverageConfig = {};

  if (obj.enabled !== undefined) {
    if (typeof obj.enabled === 'boolean') {
      resolved.enabled = obj.enabled;
    } else {
      warnings.push(`Invalid coverage.enabled "${String(obj.enabled)}" (expected boolean).`);
    }
  }

  if (obj.formats !== undefined) {
    if (!Array.isArray(obj.formats)) {
      warnings.push(
        `Invalid coverage.formats "${String(obj.formats)}" (expected array of cli|markdown|html|json).`
      );
    } else {
      const validFormats: CoverageFormat[] = [];
      for (const fmt of obj.formats) {
        if (typeof fmt === 'string' && VALID_COVERAGE_FORMATS.has(fmt as CoverageFormat)) {
          if (!validFormats.includes(fmt as CoverageFormat)) {
            validFormats.push(fmt as CoverageFormat);
          }
        } else {
          warnings.push(
            `Unknown coverage format "${String(fmt)}". Expected cli, markdown, html, or json.`
          );
        }
      }
      if (validFormats.length > 0) {
        resolved.formats = validFormats;
      }
    }
  }

  if (obj.outputDir !== undefined) {
    if (typeof obj.outputDir === 'string' && obj.outputDir.trim().length > 0) {
      const trimmed = obj.outputDir.trim();
      if (isPathInsideCwd(trimmed, cwd)) {
        resolved.outputDir = trimmed;
      } else {
        warnings.push(
          `Warning: coverage.outputDir "${trimmed}" resolves outside the project root (${cwd}). Ignoring.`
        );
      }
    } else {
      warnings.push(
        `Invalid coverage.outputDir "${String(obj.outputDir)}" (expected non-empty string).`
      );
    }
  }

  if (obj.reportPath !== undefined) {
    if (typeof obj.reportPath === 'string' && obj.reportPath.trim().length > 0) {
      const trimmed = obj.reportPath.trim();
      if (isPathInsideCwd(trimmed, cwd)) {
        resolved.reportPath = trimmed;
      } else {
        warnings.push(
          `Warning: coverage.reportPath "${trimmed}" resolves outside the project root (${cwd}). Ignoring.`
        );
      }
    } else {
      warnings.push(
        `Invalid coverage.reportPath "${String(obj.reportPath)}" (expected non-empty string).`
      );
    }
  }

  const include = parseStringList(obj.include, 'include', warnings);
  if (include) resolved.include = include;

  const exclude = parseStringList(obj.exclude, 'exclude', warnings);
  if (exclude) resolved.exclude = exclude;

  if (obj.thresholds !== undefined) {
    if (
      typeof obj.thresholds !== 'object' ||
      obj.thresholds === null ||
      Array.isArray(obj.thresholds)
    ) {
      warnings.push(`Invalid coverage.thresholds "${String(obj.thresholds)}" (expected object).`);
    } else {
      const rawThresh = obj.thresholds as Record<string, unknown>;
      const thresholds: CoverageThresholdConfig = {};
      for (const key of THRESHOLD_KEYS) {
        const val = rawThresh[key];
        if (val === undefined) continue;
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100) {
          thresholds[key] = val;
        } else {
          warnings.push(
            `Invalid coverage.thresholds.${key} "${String(val)}" (expected number between 0 and 100).`
          );
        }
      }
      if (Object.keys(thresholds).length > 0) {
        resolved.thresholds = thresholds;
      }
    }
  }

  return { coverage: resolved, warnings };
}
