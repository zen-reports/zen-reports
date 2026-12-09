import { existsSync, readFileSync } from 'fs';
import { createRequire } from 'module';
import { platform, release, type, version } from 'os';
import { resolve } from 'path';

/**
 * Returns OS friendly name for system diagnostic output and report metadata.
 *
 * @returns Operating system name (e.g. 'macOS 23.6.0', 'Windows 10 Pro', 'Ubuntu 24.04 LTS').
 */
export function getOsName(): string {
  const p = platform();

  if (p === 'darwin') return `macOS ${release()}`;
  if (p === 'win32') return `${version()}`;
  if (p === 'linux') {
    try {
      if (existsSync('/etc/os-release')) {
        const content = readFileSync('/etc/os-release', 'utf8');
        const match = content.match(/^PRETTY_NAME="?([^"\n]+)"?/m);

        if (match && match[1]) return match[1];
      }
    } catch {
      /* ignore */
    }

    return 'Linux';
  }

  return type();
}

/**
 * Resolves the execution environment of the current run from the `CI` environment
 * variable.
 *
 * @returns 'ci' when the CI environment variable is set, otherwise 'local'.
 */
export function getExecutionEnvironment(): string {
  return process.env.CI ? 'ci' : 'local';
}

/**
 * Detects installed @playwright/test package version in the project.
 *
 * @param cwd - Project directory path.
 * @returns Installed Playwright version string or undefined if not installed.
 */
export function getPlaywrightVersion(cwd: string = process.cwd()): string | undefined {
  try {
    const req = createRequire(resolve(cwd, 'package.json'));
    const pwPkg = req('@playwright/test/package.json');

    return pwPkg.version || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Detects installed vitest package version in the project.
 *
 * @param cwd - Project directory path.
 * @returns Installed vitest version string or undefined if not installed.
 */
export function getVitestVersion(cwd: string = process.cwd()): string | undefined {
  try {
    const req = createRequire(resolve(cwd, 'package.json'));
    const vitestPkg = req('vitest/package.json');

    return vitestPkg.version || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves the report output directory name from the environment.
 * Prefers `ZEN_REPORT_OUTPUT`; falls back to the legacy `PW_REPORTER_OUTPUT` alias,
 * then to the default `zen-report`.
 *
 * @returns Directory name (relative or absolute) used to locate the report output.
 */
export function getReportOutputDir(): string {
  return process.env.ZEN_REPORT_OUTPUT || process.env.PW_REPORTER_OUTPUT || 'zen-report';
}

/**
 * Detects installed package version of the CLI or reporter.
 *
 * @returns Package version string or 'unknown'.
 */
export function getZenReporterVersion(): string {
  const req = createRequire(import.meta.url);

  try {
    const pkg = req('../package.json');

    return pkg.version || 'unknown';
  } catch {
    return 'unknown';
  }
}
