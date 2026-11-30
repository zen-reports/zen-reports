import {
  getOsName,
  getPlaywrightVersion,
  getVitestVersion,
  getZenReporterVersion,
} from './common.js';

/**
 * Prints system environment diagnostics including node, OS, and the detected
 * test runner version (`@playwright/test` for Playwright projects, `vitest`
 * for Vitest projects).
 *
 * @param {string} [cwd=process.cwd()] - Current working directory.
 */
export function handleEnv(cwd = process.cwd()) {
  console.log(`zen-reporter version: ${getZenReporterVersion()}`);

  const playwrightVersion = getPlaywrightVersion(cwd);
  const vitestVersion = getVitestVersion(cwd);

  if (playwrightVersion) {
    console.log(`@playwright/test version: ${playwrightVersion}`);
  }
  if (vitestVersion) {
    console.log(`vitest version: ${vitestVersion}`);
  }
  if (!playwrightVersion && !vitestVersion) {
    console.log('Test runner: no @playwright/test or vitest installation detected');
  }

  console.log(`Node.js version: ${process.version}`);
  console.log(`OS: ${getOsName()}`);
}
