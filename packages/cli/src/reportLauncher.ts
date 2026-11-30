import { spawn } from 'child_process';
import * as fs from 'fs';
import { createRequire } from 'module';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { detectPackageManager } from './packageManager.js';

/**
 * Finds the absolute path to `bin/zen-reporter.js` by checking @zen-reports/zen-cli and parent directories.
 *
 * @returns Absolute path to `bin/zen-reporter.js`, or `null` if not found.
 */
export function findBinPath(): string | null {
  const moduleFile =
    typeof __filename !== 'undefined' ? __filename : fileURLToPath(import.meta.url);

  // 1. Resolve through @zen-reports/zen-cli package resolution
  try {
    const req = createRequire(moduleFile);
    const cliPkgJson = req.resolve('@zen-reports/zen-cli/package.json');
    const binPath = path.join(path.dirname(cliPkgJson), 'bin', 'zen-reporter.js');
    if (fs.existsSync(binPath)) {
      return binPath;
    }
  } catch {
    /* fallback to directory walking */
  }

  // 2. Fallback: check current and parent directories
  let dir = path.dirname(moduleFile);
  for (let i = 0; i < 4; i++) {
    const candidate = path.join(dir, 'bin', 'zen-reporter.js');
    if (fs.existsSync(candidate)) {
      return candidate;
    }

    const parent = path.dirname(dir);
    if (parent === dir) break;

    dir = parent;
  }

  return null;
}

/**
 * Helper to construct the terminal command string for opening the generated report.
 *
 * @param pm - Optional package manager name (defaults to auto-detection).
 * @param cwd - Current working directory.
 * @returns Command string (e.g. `npx zr show` or `pnpm zr show`).
 */
export function getShowReportCommand(pm?: string, cwd: string = process.cwd()): string {
  const manager = pm || detectPackageManager(cwd);

  switch (manager) {
    case 'pnpm':
      return 'pnpm zr show';
    case 'yarn':
      return 'yarn zr show';
    case 'bun':
      return 'bunx zr show';
    default:
      return 'npx zr show';
  }
}

/**
 * Automatically opens the generated report using `zr show` if the configured
 * mode allows it.
 *
 * @param mode - Open automatically mode ('always', 'never', or 'on-failure-only').
 * @param outputDir - Report output directory path.
 * @param hasFailure - Whether the run contained failed, timed out, or interrupted tests.
 * @returns Boolean indicating whether the report was opened automatically.
 */
export function maybeOpenReport(
  mode: 'always' | 'never' | 'on-failure-only',
  outputDir: string,
  hasFailure: boolean
): boolean {
  if (mode === 'never') return false;

  if (mode === 'on-failure-only' && !hasFailure) {
    return false;
  }

  const binPath = findBinPath();
  if (!binPath) return false;

  try {
    const child = spawn(process.execPath, [binPath, 'show'], {
      cwd: process.cwd(),
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, ZEN_REPORT_OUTPUT: outputDir },
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}
