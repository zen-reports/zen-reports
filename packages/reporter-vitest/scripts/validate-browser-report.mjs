/**
 * Validates the `zen-report-browser/report.json` produced by a browser-mode
 * Vitest run (`vitest.browser.config.ts`), proving the ZenVitestReporter
 * works when tests execute inside a real browser.
 *
 * Exits with a non-zero code and a message on the first failed assertion.
 */
import { existsSync } from 'fs';
import { readFileSync } from 'fs';
import * as path from 'path';

const outputDir = path.resolve(process.cwd(), 'zen-report-browser');
const reportPath = path.join(outputDir, 'report.json');
const htmlPath = path.join(outputDir, 'index.html');

/**
 * Asserts a condition and exits with a descriptive error when it fails.
 *
 * @param {boolean} condition - The assertion result.
 * @param {string} message - Description of the failed assertion.
 * @returns {void}
 */
function assert(condition, message) {
  if (!condition) {
    console.error(`✗ browser-mode report validation failed: ${message}`);
    process.exit(1);
  }
}

assert(existsSync(reportPath), `report.json not found at ${reportPath}`);
assert(existsSync(htmlPath), `index.html not found at ${htmlPath}`);

// Expected shape: { testRun: { runner, suites: [{ title, cases: [{ status, stdout?, stderr? }] }],
//                    summary: { total, passed, failed, timedOut, interrupted } } }
const { testRun } = JSON.parse(readFileSync(reportPath, 'utf8'));
const { summary } = testRun;

assert(testRun.runner === 'vitest', `unexpected runner "${testRun.runner}"`);
assert(summary.total === 5, `expected 5 total cases, got ${summary.total}`);
assert(summary.passed === 5, `expected 5 passed cases, got ${summary.passed}`);
assert(summary.failed === 0, `expected 0 failed cases, got ${summary.failed}`);
assert(summary.timedOut === 0, `expected 0 timed out cases, got ${summary.timedOut}`);
assert(summary.interrupted === 0, `expected 0 interrupted cases, got ${summary.interrupted}`);

assert(testRun.suites.length === 2, `expected 2 suites, got ${testRun.suites.length}`);
const suiteTitles = testRun.suites.map((s) => s.title);
assert(
  suiteTitles.includes('tests/browser-mode.spec.ts') &&
    suiteTitles.includes('tests/browser-interaction.spec.ts'),
  `unexpected suite titles: ${suiteTitles.join(', ')}`
);
assert(
  testRun.suites.flatMap((s) => s.cases).every((c) => c.status === 'passed'),
  `expected all cases passed, got ${testRun.suites
    .flatMap((s) => s.cases)
    .map((c) => c.status)
    .join(', ')}`
);

const modeSuite = testRun.suites.find((s) => s.title === 'tests/browser-mode.spec.ts');
const withLogs = modeSuite?.cases.find((c) => c.stdout && c.stderr);
assert(Boolean(withLogs), 'no case has both stdout and stderr captured');
assert(
  withLogs?.stdout?.includes('browser-mode stdout marker'),
  `stdout missing the marker; got: ${JSON.stringify(withLogs?.stdout)}`
);
assert(
  withLogs?.stderr?.includes('browser-mode stderr marker'),
  `stderr missing the marker; got: ${JSON.stringify(withLogs?.stderr)}`
);

console.log('✓ Browser-mode validation passed: reporter works when tests run in the browser.');
