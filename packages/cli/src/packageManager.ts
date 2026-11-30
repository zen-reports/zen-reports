import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * Detects the package manager used in the target directory based on lockfiles or package.json settings.
 *
 * @param cwd - Current working directory to inspect.
 * @returns Name of the detected package manager ('pnpm', 'yarn', 'bun', or 'npm').
 */
export function detectPackageManager(cwd: string = process.cwd()): string {
  const lockfiles: [string, string][] = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
    ['package-lock.json', 'npm'],
  ];

  for (const [file, manager] of lockfiles) {
    if (existsSync(resolve(cwd, file))) return manager;
  }

  if (existsSync(resolve(cwd, '.npmrc'))) return 'npm';

  try {
    const pkgPath = resolve(cwd, 'package.json');

    if (existsSync(pkgPath)) {
      const pkgJson = JSON.parse(readFileSync(pkgPath, 'utf8'));

      if (pkgJson.packageManager) return pkgJson.packageManager.split('@')[0];
    }
  } catch {
    // Ignore any error and return "npm" as the package manager.
  }

  return 'npm';
}
