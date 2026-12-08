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
  // In CJS eval contexts (`node -e`), `__filename` is the placeholder
  // string "[eval]" rather than a path; validate before relying on it.
  const cjsFileName =
    typeof __filename === 'string' && __filename.length > 0 && fs.existsSync(__filename)
      ? __filename
      : undefined;
  const moduleFile = cjsFileName ?? fileURLToPath(import.meta.url);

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
 * @param remote - Whether to include the `--remote` flag for remote history mode.
 * @returns Command string (e.g. `npx zr show` or `pnpm zr show --remote`).
 */
export function getShowReportCommand(
  pm?: string,
  cwd: string = process.cwd(),
  remote?: boolean
): string {
  const manager = pm || detectPackageManager(cwd);
  const suffix = remote ? ' --remote' : '';

  switch (manager) {
    case 'pnpm':
      return `pnpm zr show${suffix}`;
    case 'yarn':
      return `yarn zr show${suffix}`;
    case 'bun':
      return `bunx zr show${suffix}`;
    default:
      return `npx zr show${suffix}`;
  }
}

/**
 * Environment variables set by test runners inside their worker processes
 * (the processes that execute test files). Custom reporters run in the
 * runner's main process, where none of these are set.
 *
 * - Vitest sets `VITEST_WORKER_ID` in each worker.
 * - Playwright sets `TEST_WORKER_INDEX` in each worker.
 * - Jest sets `JEST_WORKER_ID` in each worker.
 */
const TEST_WORKER_ENV_VARS = ['VITEST_WORKER_ID', 'TEST_WORKER_INDEX', 'JEST_WORKER_ID'];

/**
 * Checks whether the current process is a test-runner worker process.
 *
 * @returns Boolean indicating whether a test-runner worker environment variable is set.
 */
function isTestWorker(): boolean {
  return TEST_WORKER_ENV_VARS.some((envVar) => process.env[envVar] != null);
}

/**
 * Automatically opens the generated report using `zr show` if the configured
 * mode allows it.
 *
 * Never spawns the report server or launches a browser when running inside a
 * test-runner worker (Vitest, Playwright, or Jest): unit tests drive the
 * reporter directly and must not open the user's browser or leave detached
 * servers behind. Real runs invoke the reporter from the runner's main
 * process, where none of the worker variables are set.
 *
 * The spawn is fire-and-forget (detached, stdio ignored), so no failure signal
 * comes back from the server process. The report's `index.html` is therefore
 * verified before spawning so that `true` only means a server can actually be
 * served.
 *
 * @param mode - Open automatically mode ('always', 'never', or 'on-failure-only').
 * @param outputDir - Report output directory path (relative or absolute).
 * @param hasFailure - Whether the run contained failed, timed out, or interrupted tests.
 * @returns Boolean indicating whether the report was opened automatically.
 */
export function maybeOpenReport(
  mode: 'always' | 'never' | 'on-failure-only',
  outputDir: string,
  hasFailure: boolean
): boolean {
  if (isTestWorker()) return false;

  if (mode === 'never') return false;

  if (mode === 'on-failure-only' && !hasFailure) {
    return false;
  }

  if (!fs.existsSync(path.resolve(outputDir, 'index.html'))) {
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
