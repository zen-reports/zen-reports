/**
 * Browser-mode validation fixture for the Zen Vitest reporter.
 *
 * This spec only runs under `vitest.browser.config.ts`, which enables Vitest
 * browser mode (`test.browser` with the `@vitest/browser-playwright` provider).
 * It proves the reporter works when tests execute in a real browser:
 *
 * - the browser DOM is actually available (`document` assertions);
 * - `onUserConsoleLog` still delivers stdout/stderr captured in the browser
 *   back to the reporter;
 * - the generated `zen-report-browser/report.json` is validated by
 *   `scripts/validate-browser-report.mjs` after the run finishes.
 *
 * The fixture is intentionally passing so the run exits 0 and the reporter's
 * `onTestRunEnd` completes normally.
 */
import { expect, it } from 'vitest';

const STDOUT_MARKER = 'browser-mode stdout marker';
const STDERR_MARKER = 'browser-mode stderr marker';

it('runs inside a real browser with DOM access', async () => {
  const element = document.createElement('div');
  element.textContent = 'zen-reporter browser mode';
  document.body.appendChild(element);
  // The default browser-mode tester page title proves we are inside a real browser.
  expect(document.title).toMatch(/Vitest Browser/);
  expect(document.body.textContent).toContain('zen-reporter browser mode');
});

it('captures console output for the reporter in browser mode', async () => {
  console.log(STDOUT_MARKER);
  console.error(STDERR_MARKER);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(true).toBe(true);
});
