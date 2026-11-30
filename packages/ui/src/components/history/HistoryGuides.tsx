import GuideModal from '@/components/shared/GuideModal';

interface HistoryGuidesProps {
  isRunsModalOpen: boolean;
  onCloseRunsModal: () => void;
  isFileModalOpen: boolean;
  onCloseFileModal: () => void;
  isTestModalOpen: boolean;
  onCloseTestModal: () => void;
}

export default function HistoryGuides({
  isRunsModalOpen,
  onCloseRunsModal,
  isFileModalOpen,
  onCloseFileModal,
  isTestModalOpen,
  onCloseTestModal,
}: HistoryGuidesProps) {
  return (
    <>
      {/* Test Runs Interactive Modal Guide */}
      <GuideModal
        isOpen={isRunsModalOpen}
        onClose={onCloseRunsModal}
        title="Historical Test Runs Guide"
        subtitle="Column definitions, worker execution modes, and quality health thresholds"
      >
        <p>
          The{' '}
          <strong className="text-text-ink dark:text-text-on-primary">Test Runs Audit Log</strong>{' '}
          provides a complete historical record of every test suite execution processed and saved in
          Zen Reports&apos; run store.
        </p>
        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Table Column Definitions:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Run Name:</strong> Name or dynamic run label assigned to the test execution.
            </li>
            <li>
              <strong>Branch:</strong> Git branch associated with the test run, including commit
              hash details on hover. Displays a dash (`—`) when git metadata was not recorded.
            </li>
            <li>
              <strong>Mode:</strong> Indicates whether the run executed sequentially (Serial) or in
              parallel across multiple worker processes (--workers).
            </li>
            <li>
              <strong>Start Time:</strong> Local timestamp of when the run started. Shows a
              "Filtered" pill in its header when an active date range filter is applied.
            </li>
            <li>
              <strong>Duration:</strong> Total wall-clock execution time elapsed for the test run.
            </li>
            <li>
              <strong>Time Saved:</strong> Net time saved via parallel execution compared to
              sequential effort (e.g. ⚡ 3m 45s saved with 4.2x speedup). When parallel execution
              overhead exceeds sequential effort, it displays the extra time spent (e.g. ⚠️ +12s
              with 0.8x speedup).
            </li>
            <li>
              <strong>Files:</strong> Total number of distinct test spec files executed in the run.
            </li>
            <li>
              <strong>Tests:</strong> Total number of individual test cases executed in the run.
            </li>
            <li>
              <strong>Status Breakdown:</strong> Counts of Passed, Flaky, Failed, Skipped, Timed
              Out, and Interrupted test results.
            </li>
            <li>
              <strong>Pass Rate:</strong> Overall pass percentage of the run, counting Flaky passes
              as passing ((Passed + Flaky) / Total). Rendered as a color-coded health badge
              described in the "Pass Rate Health Categories &amp; Status Badges" section below.
            </li>
            <li>
              <strong>Report:</strong> Action column that switches the dashboard to that run's full
              report; the currently viewed run shows an eye marker instead of a button.
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Interpretation of Speedup Ratio:
          </div>
          <p className="text-xs text-text-body-mid dark:text-text-muted">
            Speedup ratio (S = Sequential Effort / Wall-Clock Duration) is a positive ratio
            comparing total test work against wall-clock duration:
          </p>
          <ul className="list-inside list-disc space-y-1 text-xs">
            <li>
              <strong>S &gt; 1.0 (Parallel Speedup):</strong> Parallel execution saved time (e.g. ⚡
              2.5x speedup).
            </li>
            <li>
              <strong>S = 1.0 (Neutral):</strong> Parallel duration matched sequential effort.
            </li>
            <li>
              <strong>0 &lt; S &lt; 1.0 (Parallel Overhead):</strong> Worker creation, IPC
              serialization, or setup overhead exceeded parallelism gains (e.g. ⚠️ 0.8x speedup).
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Pass Rate Health Categories & Status Badges:
          </div>
          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
            <div className="rounded bg-success-50 p-2.5 font-medium text-success-700 dark:bg-success-500/20 dark:text-success-400">
              <div className="mb-1 text-xs font-bold">🟢 ≥90% (Excellent)</div>
              Suite is healthy and meets quality target for automated CI/CD deployment gates.
            </div>
            <div className="rounded bg-warning-50 p-2.5 font-medium text-warning-700 dark:bg-warning-500/20 dark:text-warning-500">
              <div className="mb-1 text-xs font-bold">🟡 60–89% (Needs Improvement)</div>
              Elevated failure volume or flakiness present. Developer triage recommended.
            </div>
            <div className="rounded bg-danger-50 p-2.5 font-medium text-danger-700 dark:bg-danger-500/20 dark:text-danger-400">
              <div className="mb-1 text-xs font-bold">🔴 &lt;60% (Critical)</div>
              Severe test suite breakage or infrastructure outage requiring immediate fix.
            </div>
          </div>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Filtering & Export Capabilities:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Date Range Filter:</strong> Filter test runs for All Time, specific calendar
              months, or custom date ranges.
            </li>
            <li>
              <strong>Search & Filter:</strong> Instantly filter test runs by run name, git branch,
              or commit hash (short or full SHA) without clearing active date filters.
            </li>
            <li>
              <strong>Export CSV:</strong> Download the complete filtered dataset of test runs
              (including branch information) to an RFC 4180-compliant CSV file, ignoring pagination
              limits.
            </li>
          </ul>
        </div>
      </GuideModal>

      {/* File History Interactive Modal Guide */}
      <GuideModal
        isOpen={isFileModalOpen}
        onClose={onCloseFileModal}
        title="File Execution History Guide"
        subtitle="Historical spec file metrics, test aggregation, and cross-run pass rate indicators"
      >
        <p>
          The <strong className="text-text-ink dark:text-text-on-primary">File History</strong>{' '}
          table provides an aggregated breakdown of test execution stats across all test runs stored
          in Zen Reports, grouped by spec file.
        </p>
        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Table Column Definitions:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Spec File:</strong> Relative path of the Playwright test specification file.
            </li>
            <li>
              <strong>Runs:</strong> Count of unique historical test execution runs containing tests
              from this spec file in the active date range.
            </li>
            <li>
              <strong>Total Tests:</strong> Cumulative count of test cases executed across all
              matching runs for this spec file.
            </li>
            <li>
              <strong>Status Breakdown:</strong> Aggregate counts for Passed, Flaky, Failed, Timed
              Out, Interrupted, and Skipped test outcomes.
            </li>
            <li>
              <strong>Pass Rate:</strong> Overall pass percentage across all test executions for
              this file (`((Passed + Flaky) / Total) * 100`).
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Filtering & Export Capabilities:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Date Range Filter:</strong> Filter spec file execution metrics for All Time,
              specific calendar months, or custom date ranges.
            </li>
            <li>
              <strong>Spec File Search:</strong> Instantly filter spec files by filename or path
              substring without clearing active date filters.
            </li>
            <li>
              <strong>Export CSV:</strong> Download the complete set of filtered spec file
              performance metrics to an RFC 4180-compliant CSV file (un-paginated).
            </li>
          </ul>
        </div>
      </GuideModal>

      {/* Test History Interactive Modal Guide */}
      <GuideModal
        isOpen={isTestModalOpen}
        onClose={onCloseTestModal}
        title="Test Execution History Guide"
        subtitle="Historical test-level performance, execution breakdown across runs, and pass rate indicators"
      >
        <p>
          The <strong className="text-text-ink dark:text-text-on-primary">Test History</strong>{' '}
          table provides a granular breakdown of stats for individual tests over executed test runs
          in Zen Reports.
        </p>
        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Table Column Definitions:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Test:</strong> Name / title of the individual test case.
            </li>
            <li>
              <strong>Suite & Spec File:</strong> Containing test suite hierarchy and spec file
              location.
            </li>
            <li>
              <strong>Project:</strong> Target execution browser configuration (e.g. chromium,
              firefox).
            </li>
            <li>
              <strong>Runs:</strong> Count of unique historical test runs that executed this test.
            </li>
            <li>
              <strong>Status Breakdown:</strong> Aggregate execution counts for Passed, Flaky,
              Failed, Timed Out, Interrupted, and Skipped outcomes.
            </li>
            <li>
              <strong>Avg Duration:</strong> Average runtime duration of the test case across runs.
            </li>
            <li>
              <strong>Pass Rate:</strong> Percentage of successful executions for this test
              (`((Passed + Flaky) / Total) * 100`).
            </li>
          </ul>
        </div>

        <div className="space-y-2 rounded-md border border-border-default bg-surface-50 p-4">
          <div className="text-xs font-bold tracking-wider text-text-ink dark:text-text-on-primary">
            Filtering & Export Capabilities:
          </div>
          <ul className="list-inside list-disc space-y-1">
            <li>
              <strong>Date Range Filter:</strong> Filter test execution metrics for All Time,
              specific calendar months, or custom date ranges.
            </li>
            <li>
              <strong>Text Search Filter (Visible Columns):</strong> Dynamically search visible
              columns (Test Title, Suite, Spec File, and Project) without resetting active date
              filters.
            </li>
            <li>
              <strong>Export CSV:</strong> Download all filtered test case history rows to an RFC
              4180-compliant CSV file, including un-paginated items.
            </li>
          </ul>
        </div>
      </GuideModal>
    </>
  );
}
