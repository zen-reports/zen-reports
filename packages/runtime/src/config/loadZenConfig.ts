import * as fs from 'fs';
import * as path from 'path';
import { createJiti } from 'jiti';

/**
 * Candidate Zen Reports config file names probed in each directory, in
 * precedence order. The first existing file wins.
 */
const ZEN_CONFIG_FILENAMES = ['zen.config.ts', 'zen.config.js'];

/**
 * Validates that a loaded config value is a plain object of reporter options.
 *
 * @param value - The value exported by the config module.
 * @param filePath - Absolute path of the config file (used in error messages).
 * @returns {Record<string, unknown>} The validated options object.
 * @throws {Error} When the value is a function, a promise, an array, or otherwise not a plain object.
 */
function assertPlainZenConfig(value: unknown, filePath: string): Record<string, unknown> {
  if (typeof value === 'function') {
    throw new Error(
      `Zen Reports: ${filePath} must default-export a plain object of reporter options (e.g. { projectName: "My Project" }); functions are not supported.`
    );
  }
  if (value instanceof Promise) {
    throw new Error(
      `Zen Reports: ${filePath} resolved to a promise; top-level await is not supported. Default-export a plain object of reporter options instead.`
    );
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(
      `Zen Reports: ${filePath} must default-export a plain object of reporter options (e.g. { projectName: "My Project" }).`
    );
  }
  return value as Record<string, unknown>;
}

/**
 * Loads a JavaScript/TypeScript Zen config file (`.ts` or `.js`)
 * through jiti and validates its default export.
 *
 * @param filePath - Absolute path of the code config file.
 * @returns {Record<string, unknown>} The options object from the module's default export.
 * @throws {Error} When the module fails to load or does not default-export a plain object.
 */
function loadCodeZenConfig(filePath: string): Record<string, unknown> {
  let moduleExports: unknown;
  try {
    const jiti = createJiti(filePath);
    moduleExports = jiti(filePath);
  } catch (error) {
    throw new Error(
      `Zen Reports: failed to load ${filePath}. Fix or remove the file; its options are not used silently. ` +
        `Cause: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }

  // jiti's interop exposes ESM default exports (and CJS module.exports) under `default`.
  const value =
    typeof moduleExports === 'object' &&
    moduleExports !== null &&
    !Array.isArray(moduleExports) &&
    'default' in moduleExports
      ? (moduleExports as { default: unknown }).default
      : moduleExports;

  return assertPlainZenConfig(value, filePath);
}

/**
 * Returns the first existing file from `fileNames` in `dir`, preserving the
 * given precedence order (earlier names win).
 *
 * @param dir - Directory to probe.
 * @param fileNames - Candidate file names in precedence order.
 * @returns The absolute path of the first existing file, or `undefined` when none exist.
 */
function findFirstExistingConfigFile(dir: string, fileNames: string[]): string | undefined {
  for (const fileName of fileNames) {
    const filePath = path.join(dir, fileName);
    if (fs.existsSync(filePath)) {
      return filePath;
    }
  }
  return undefined;
}

/**
 * Loads the optional Zen Reports configuration.
 *
 * Resolution order:
 * 1. `ZEN_CONFIG_FILE` — when set, loads exactly that file (resolved against
 *    `cwd`) and skips discovery; a missing file is a hard error.
 * 2. Otherwise, probes for `zen.config.ts`/`zen.config.js` in `startDir` (first
 *    existing file wins) and walks up the parent directories towards `cwd`
 *    (inclusive).
 *
 * Configs are evaluated with jiti, so they may read `process.env` and use
 * comments or computed values; only their default export is used, and it must be
 * a plain object.
 *
 * @param startDir - Directory to probe first (e.g. the test runner config file directory).
 * @param cwd - Current working directory; walk-up never crosses above this directory.
 * @returns The parsed options object, or `null` when no config file is found.
 * @throws {Error} When `ZEN_CONFIG_FILE` points to a missing file, or a discovered config file cannot be read, parsed, or does not contain a plain object.
 */
export function loadZenConfig(
  startDir: string,
  cwd: string = process.cwd()
): Record<string, unknown> | null {
  // 1. Explicit file override — bypasses discovery entirely.
  const explicitFile = process.env.ZEN_CONFIG_FILE?.trim();
  if (explicitFile) {
    const resolved = path.resolve(cwd, explicitFile);
    if (!fs.existsSync(resolved)) {
      throw new Error(
        `Zen Reports: ZEN_CONFIG_FILE points to a file that does not exist: ${resolved}`
      );
    }
    return loadCodeZenConfig(resolved);
  }

  // 2. Walk up towards cwd, stopping at the first directory holding a config file.
  const cwdResolved = path.resolve(cwd);
  let dir = path.resolve(startDir);

  for (;;) {
    const filePath = findFirstExistingConfigFile(dir, ZEN_CONFIG_FILENAMES);
    if (filePath) {
      return loadCodeZenConfig(filePath);
    }

    if (dir === cwdResolved) {
      break;
    }
    // Stop when the walk would leave the working directory or the filesystem root.
    if (path.relative(cwdResolved, dir).startsWith('..')) {
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }

  return null;
}
