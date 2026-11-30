import GuideModal from '@/components/shared/GuideModal';

export type InsightModalType = 'flaky-tests' | 'regressions' | 'slowest-tests' | null;

interface InsightsGuidesProps {
  activeModal: InsightModalType;
  onClose: () => void;
}

/**
 * Renders the Insights tab guide modals: one modal per insight type, opened by
 * the active modal id and closed via the onClose callback.
 * @param activeModal - The insight guide modal id currently open, or null.
 * @param onClose - Callback that clears the open modal.
 * @returns The guide modals for the Insights tab.
 */
export default function InsightsGuides({ activeModal, onClose }: InsightsGuidesProps) {
  return (
    <>
      <GuideModal
        isOpen={activeModal === 'flaky-tests'}
        onClose={onClose}
        title="Flaky Test Analytics Guide"
        subtitle="Metric definitions, targets, and diagnostic guidelines for Zen Reports"
      >
        <p>
          The{' '}
          <strong className="text-text-ink dark:text-text-on-primary">Flaky Tests Analytics</strong>{' '}
          table identifies non-deterministic tests across historical test runs: tests that failed
          (or timed out) in one run and passed in another, or tests that failed on the first attempt
          but passed on an automatic retry within a single run. Rows are sorted by failed-run count,
          so the most unstable tests come first.
        </p>

        <div className="space-y-1.5 rounded-md border border-success-500/20 bg-success-500/5 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-text-ink dark:text-text-on-primary">
            <span className="font-bold text-success-600 dark:text-success-400">
              ⚠️ Note on Flakiness & Retry Definitions:
            </span>
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Insights Tab (Historical Instability):</strong> Evaluates non-deterministic
              test behavior aggregated across multiple historical runs over time.
            </li>
            <li>
              <strong>Files, Projects & Overview Tabs (In-Run Retries):</strong> Measures
              Playwright&apos;s official in-run retry status (test cases that failed initial
              execution but passed upon automatic retry within the single run).
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Table Columns:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Suite:</strong> The suite (folder path) that contains the test.
            </li>
            <li>
              <strong>Test:</strong> The test title.
            </li>
            <li>
              <strong>Project:</strong> The Playwright project the test ran under.
            </li>
            <li>
              <strong>Last Flaky Date:</strong> Local timestamp of the most recent run in which the
              test was flaky (failed, timed out, or passed after a retry). Shows a "Filtered" pill
              in its header when a date range filter is active.
            </li>
            <li>
              <strong>Failed Runs:</strong> How many historical runs the test ended as failed or
              timed out (highlighted when greater than 0).
            </li>
            <li>
              <strong>Passed Runs:</strong> How many historical runs the test passed (highlighted
              when greater than 0).
            </li>
            <li>
              <strong>Recovered by Retry:</strong> How many historical runs the test failed on the
              first attempt but passed on an automatic retry (highlighted when greater than 0).
            </li>
            <li>
              <strong>Total Runs:</strong> Total historical runs in which the test appeared.
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Remediation Guidelines:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Recovered by Retry:</strong> Tracks tests that failed on attempt #1 but passed
              on automatic retry.
            </li>
            <li>
              <strong>Eliminate Pauses:</strong> Replace explicit `page.waitForTimeout()` delays
              with web-first assertions like `expect(locator).toBeVisible()`.
            </li>
            <li>
              <strong>State Isolation:</strong> Ensure test cases do not share global mutable state
              or session tokens.
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Filtering & Export Capabilities:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Date Range Filter:</strong> Filter flaky test analytics for All Time, specific
              calendar months, or custom date ranges.
            </li>
            <li>
              <strong>Test Search:</strong> Dynamically search tests by title, suite, or project
              without clearing active date filters.
            </li>
            <li>
              <strong>Export CSV:</strong> Download all filtered flaky test records into an RFC
              4180-compliant CSV file (un-paginated).
            </li>
          </ul>
        </div>
      </GuideModal>

      <GuideModal
        isOpen={activeModal === 'regressions'}
        onClose={onClose}
        title="Test Regressions Guide"
        subtitle="Metric definitions, targets, and diagnostic guidelines for Zen Reports"
      >
        <p>
          The <strong className="text-text-ink dark:text-text-on-primary">Test Regressions</strong>{' '}
          table tracks test cases that previously succeeded in an earlier run but broke and failed
          in a subsequent execution.
        </p>
        <div className="space-y-2.5 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Last Run Status Meanings & Next Actions Required:
          </div>
          <div className="space-y-2">
            <div className="grid grid-cols-[100px_1fr] items-start gap-3 rounded border border-border-default bg-surface-100 p-2.5">
              <div className="shrink-0 pt-0.5">
                <span className="inline-flex w-full items-center justify-center rounded-full bg-success-50 px-2.5 py-0.5 text-center text-xs font-semibold text-success-600 dark:bg-success-500/10 dark:text-success-500">
                  Passed
                </span>
              </div>
              <div>
                <div className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                  Regression Possibly Resolved
                </div>
                <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
                  The test regressed in a prior run, but passed cleanly in the most recent run.
                  <span className="mt-1 block font-semibold text-success-600 dark:text-success-400">
                    🔍 Next Action: Perform iterative testing to ensure the regression is fully
                    resolved.
                  </span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-[100px_1fr] items-start gap-3 rounded border border-border-default bg-surface-100 p-2.5">
              <div className="shrink-0 pt-0.5">
                <span className="inline-flex w-full items-center justify-center rounded-full bg-danger-50 px-2.5 py-0.5 text-center text-xs font-semibold text-danger-600 dark:bg-danger-500/10 dark:text-danger-500">
                  Failed
                </span>
              </div>
              <div>
                <div className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                  Active Test Failure
                </div>
                <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
                  The test failed during the most recent run due to an assertion failure or uncaught
                  exception.
                  <span className="mt-1 block font-semibold text-danger-600 dark:text-danger-400">
                    ⚠️ Next Action: Priority fix required. Inspect stack trace in Failures tab.
                  </span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-[100px_1fr] items-start gap-3 rounded border border-border-default bg-surface-100 p-2.5">
              <div className="shrink-0 pt-0.5">
                <span className="inline-flex w-full items-center justify-center rounded-full bg-warning-50 px-2.5 py-0.5 text-center text-xs font-semibold text-warning-600 dark:bg-warning-500/10 dark:text-warning-500">
                  Timed Out
                </span>
              </div>
              <div>
                <div className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                  Execution Timeout
                </div>
                <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
                  The test exceeded its maximum allocated runtime (e.g. 30,000ms) without
                  completing.
                  <span className="mt-1 block font-semibold text-warning-600 dark:text-warning-500">
                    ⏱️ Next Action: Check for hanging promises, unhandled dynamic waits, or backend
                    latency.
                  </span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-[100px_1fr] items-start gap-3 rounded border border-border-default bg-surface-100 p-2.5">
              <div className="shrink-0 pt-0.5">
                <span className="inline-flex w-full items-center justify-center rounded-full bg-danger-50 px-2.5 py-0.5 text-center text-xs font-semibold text-danger-600 dark:bg-danger-500/10 dark:text-danger-500">
                  Interrupted
                </span>
              </div>
              <div>
                <div className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                  Run Cancelled / Interrupted
                </div>
                <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
                  The test run was terminated early (e.g. SIGINT or CI worker cancellation) before
                  completion.
                  <span className="mt-1 block font-semibold text-text-body-mid dark:text-text-muted">
                    🔄 Next Action: Re-run the test suite to establish current status.
                  </span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-[100px_1fr] items-start gap-3 rounded border border-border-default bg-surface-100 p-2.5">
              <div className="shrink-0 pt-0.5">
                <span className="inline-flex w-full items-center justify-center rounded-full bg-slate-200 px-2.5 py-0.5 text-center text-xs font-semibold text-slate-800 dark:bg-slate-700 dark:text-slate-200">
                  Skipped
                </span>
              </div>
              <div>
                <div className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                  Test Skipped
                </div>
                <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
                  The test was explicitly skipped via `test.skip()` or conditional tags in the last
                  run.
                  <span className="mt-1 block font-semibold text-text-body-mid dark:text-text-muted">
                    🔍 Next Action: Verify if test skip condition is still required or ready to
                    re-enable.
                  </span>
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Filtering & Export Capabilities:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Date Range Filter:</strong> Filter test regressions for All Time, specific
              calendar months, or custom date ranges.
            </li>
            <li>
              <strong>Test Search:</strong> Dynamically search tests by title, suite, or project
              without clearing active date filters.
            </li>
            <li>
              <strong>Export CSV:</strong> Download all detected regression items to an RFC
              4180-compliant CSV file (un-paginated).
            </li>
          </ul>
        </div>
      </GuideModal>

      <GuideModal
        isOpen={activeModal === 'slowest-tests'}
        onClose={onClose}
        title="Slowest Tests Guide"
        subtitle="Metric definitions, targets, and diagnostic guidelines for Zen Reports"
      >
        <p>
          The <strong className="text-text-ink dark:text-text-on-primary">Slowest Tests</strong>{' '}
          table lists the top 5 test cases with the highest average execution duration across
          history.
        </p>

        <div className="space-y-2.5 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Key Metrics Explained:
          </div>
          <ul className="list-inside list-disc space-y-1.5 text-xs text-text-body-mid dark:text-text-muted">
            <li>
              <strong className="text-text-ink dark:text-text-on-primary">Average Duration:</strong>{' '}
              The cumulative baseline execution duration across recorded historical runs.
            </li>
            <li>
              <strong className="text-text-ink dark:text-text-on-primary">Max Duration:</strong> The
              single worst-case peak runtime encountered (useful for spotting transient spikes or CI
              throttling).
            </li>
            <li>
              <strong className="text-text-ink dark:text-text-on-primary">
                Last Run Duration:
              </strong>{' '}
              The most recent recorded runtime for the test.
            </li>
            <li>
              <strong className="text-text-ink dark:text-text-on-primary">Last Run:</strong> The
              timestamp of the test's most recent run.
            </li>
            <li>
              <strong className="text-text-ink dark:text-text-on-primary">Last Run Status:</strong>{' '}
              The outcome of the test in its most recent run.
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Export Capabilities:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Export CSV:</strong> Download the slowest tests list to an RFC 4180-compliant
              CSV file.
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Diagnostic & Optimization Strategy:
          </div>
          <ul className="list-inside list-disc space-y-1.5 text-xs text-text-body-mid dark:text-text-muted">
            <li>
              <strong>Active Regression Detection:</strong> If <em>Last Run Duration</em> is
              significantly higher than <em>Average Duration</em>, recent code or test script
              updates introduced a execution bottleneck.
            </li>
            <li>
              <strong>Optimization Verification:</strong> Compare <em>Last Run Duration</em> against{' '}
              <em>Average Duration</em> after refactoring to immediately verify if performance
              improvements took effect without waiting for long-term historical averages to drift
              down.
            </li>
            <li>
              <strong>CI Pipeline Impact:</strong> Refactoring these top bottleneck tests yields the
              highest overall reduction in suite execution time.
            </li>
          </ul>
        </div>
      </GuideModal>
    </>
  );
}
