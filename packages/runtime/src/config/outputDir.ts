import * as fs from 'fs';
import * as path from 'path';
import { isPathContained } from '@zen-reports/zen-core';

/**
 * Result of resolving the `outputDir` reporter option.
 */
export interface OutputDirResolution {
  /** Output directory stored relative to `cwd` (or the default `zen-report`). */
  outputDir: string;
  /** Whether the output directory came from user configuration rather than the default. */
  isCustomOutputDir: boolean;
  /** Warnings emitted while resolving the value (invalid input, containment fallback, info notice). */
  warnings: string[];
}

/**
 * Computes the real (symlink-resolved) path of a target that may not yet exist,
 * by resolving the nearest existing ancestor and appending the remaining segments.
 *
 * @param target - Absolute target path (may not exist yet).
 * @returns Realpath of the target.
 * @throws If no existing ancestor can be resolved.
 */
function realPathOf(target: string): string {
  if (fs.existsSync(target)) {
    return fs.realpathSync(target);
  }
  const suffix: string[] = [];
  let dir = target;
  while (!fs.existsSync(dir)) {
    suffix.unshift(path.basename(dir));
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`Unable to resolve real path of "${target}"`);
    }
    dir = parent;
  }
  return [fs.realpathSync(dir), ...suffix].join(path.sep);
}

/**
 * Checks whether `rawPath` resolves lexically and via realpath inside `cwd`.
 *
 * @param rawPath - Relative or candidate path string.
 * @param cwd - Project root directory the path must remain inside.
 * @returns True if `rawPath` is safely contained within `cwd`.
 */
export function isPathInsideCwd(rawPath: string, cwd: string): boolean {
  const resolved = path.resolve(cwd, rawPath);
  const sep = path.sep;
  if (!isPathContained(resolved, cwd, sep)) {
    return false;
  }
  try {
    const realCwd = fs.realpathSync(cwd);
    const realResolved = realPathOf(resolved);
    return isPathContained(realResolved, realCwd, sep);
  } catch {
    return true;
  }
}

/**
 * Validates and resolves the `outputDir` reporter option.
 *
 * The raw value must be a non-empty string that resolves inside `cwd` (both the
 * lexical path and its symlink-resolved real path must stay contained); anything
 * else falls back to the default `zen-report` with a recorded warning.
 *
 * @param rawValue - Raw `outputDir` value from the merged config (`undefined` when unset).
 * @param cwd - Project root the output directory must stay inside.
 * @returns Resolved output directory (relative to `cwd`), custom flag, and warnings.
 */
export function resolveOutputDir(rawValue: unknown, cwd: string): OutputDirResolution {
  const warnings: string[] = [];

  if (rawValue === undefined) {
    return { outputDir: 'zen-report', isCustomOutputDir: false, warnings };
  }

  if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
    warnings.push(`Invalid outputDir "${String(rawValue)}". Falling back to default "zen-report".`);
    return { outputDir: 'zen-report', isCustomOutputDir: false, warnings };
  }

  const raw = rawValue.trim();
  const resolved = path.resolve(cwd, raw);
  const sep = path.sep;
  const inside = isPathContained(resolved, cwd, sep);
  let realContained = inside;

  // Symlink escape check: resolve symlinks and re-verify containment
  if (inside) {
    try {
      const realCwd = fs.realpathSync(cwd);
      const realResolved = realPathOf(resolved);
      if (!isPathContained(realResolved, realCwd, sep)) {
        realContained = false;
      }
    } catch {
      // If realpath fails (e.g. permission), fall back to the basic check
      realContained = inside;
    }
  }

  if (!inside || !realContained) {
    warnings.push(
      `Warning: outputDir "${raw}" resolves outside the project root (${cwd}). Falling back to default "zen-report".`
    );
    return { outputDir: 'zen-report', isCustomOutputDir: false, warnings };
  }

  // Store as relative-to-cwd for downstream path.resolve(cwd, outputDir) calls
  warnings.push(`Info: Custom outputDir configured: "${raw}".`);
  return {
    outputDir: resolved === cwd ? '.' : path.relative(cwd, resolved),
    isCustomOutputDir: true,
    warnings,
  };
}
