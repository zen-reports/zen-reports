import * as fs from 'fs';
import * as path from 'path';

/**
 * Placeholder names commonly found in `package.json` that are not useful as a display name.
 */
const UNFRIENDLY_PROJECT_NAMES = new Set([
  'test',
  'tests',
  'testing',
  'untitled',
  'untitled project',
  'project',
  'example',
  'examples',
  'demo',
  'demo-app',
  'sample',
  'sample-project',
  'app',
  'my-app',
  'my-application',
  'my-project',
  'new-project',
  'placeholder',
  'package',
  'unknown',
  'undefined',
  'unnamed',
]);

/**
 * Decides whether a candidate project name is usable as a display name for the report.
 *
 * @param name - Candidate name to evaluate (may be empty or untrimmed).
 * @returns {boolean} True when the name is usable, false when it should be skipped.
 */
function isUsableProjectName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0) return false;
  // Scoped package names (@org/pkg) are identifiers, not friendly display names.
  if (trimmed.startsWith('@')) return false;
  // Reject pure version-like tokens (1.0.0, 0.1) that occasionally leak into `name`.
  if (/^[0-9]+(\.[0-9]+)*$/.test(trimmed)) return false;
  return !UNFRIENDLY_PROJECT_NAMES.has(trimmed.toLowerCase());
}

/**
 * Reads the `name` field of the consumer project's package.json.
 *
 * @param cwd - Consumer working directory whose `package.json` is read.
 * @returns {string} The package name, or an empty string when unavailable or not a string.
 */
function readPackageName(cwd: string): string {
  try {
    const raw = fs.readFileSync(path.join(cwd, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { name?: unknown };
    if (typeof pkg.name === 'string') return pkg.name;
  } catch {
    // package.json missing or unparsable — treat as having no name.
  }
  return '';
}

/**
 * Derives a display-friendly project name from the consumer's package.json `name`,
 * falling back to the working directory basename when the package name is unfriendly.
 * Runner-specific fallbacks (e.g. the Vitest project name) and the built-in
 * default are applied by callers when this returns `undefined`.
 *
 * @param cwd - Consumer working directory.
 * @returns {string | undefined} A usable project name, or undefined when nothing usable was found.
 */
export function deriveProjectName(cwd: string): string | undefined {
  const packageName = readPackageName(cwd);
  if (isUsableProjectName(packageName)) return packageName.trim();
  const dirName = path.basename(cwd);
  if (isUsableProjectName(dirName)) return dirName;
  return undefined;
}
