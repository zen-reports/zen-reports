import GuideModal from '@/components/shared/GuideModal';
import { STEP_CATEGORIES } from '@zen-reports/zen-core/browser';

interface TrendsGuidesProps {
  passRateModalOpen: boolean;
  onClosePassRateModal: () => void;
  durationModalOpen: boolean;
  onCloseDurationModal: () => void;
  stepCategoryModalOpen: boolean;
  onCloseStepCategoryModal: () => void;
}

/**
 * Contextual help and guide modals for Trends tab charts (Pass Rate, Duration, and Step Category).
 *
 * @param props - Component properties containing open/close state handlers for each trend guide modal.
 * @returns Three guide modals for the Trends tab.
 */
export default function TrendsGuides({
  passRateModalOpen,
  onClosePassRateModal,
  durationModalOpen,
  onCloseDurationModal,
  stepCategoryModalOpen,
  onCloseStepCategoryModal,
}: TrendsGuidesProps) {
  return (
    <>
      {/* 1. Pass Rate Trend Guide Modal */}
      <GuideModal
        isOpen={passRateModalOpen}
        onClose={onClosePassRateModal}
        title="Pass Rate Trend Guide"
        subtitle="Metric definitions, targets, and diagnostic guidelines for Zen Reports"
      >
        <div className="space-y-4 text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
          {/* Overview */}
          <div>
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Overview
            </h4>
            <p>
              The <strong>Pass Rate Trend</strong> chart tracks overall test pass percentage across
              the 15 most recent historical execution runs stored in Zen Reports (a "Showing the 15
              most recent runs" note appears when more exist), providing a pulse on test suite
              stability and build quality.
            </p>
            <p>
              The pass rate counts flaky tests — those that initially failed but passed on automatic
              retry — as passing: (Passed + Flaky) / Total.
            </p>
          </div>

          {/* Interactive Chart Features & Data Table */}
          <div className="space-y-2 border-t border-border-default pt-4">
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Interactive Features & Historical Data Table
            </h4>
            <div className="space-y-2 text-xs text-text-body-mid dark:text-text-muted">
              <p>
                <strong>Interactive Hover &amp; Tooltips:</strong> Hovering over chart data points
                reveals the test run name, timestamp, and precise pass rate percentage alongside the
                breakdown of passed, flaky, failed, and other outcome counts. The corresponding row
                in the data table below is automatically highlighted.
              </p>
              <p>
                <strong>Expandable Data Table:</strong> An expandable <em>View Trend Data</em> table
                provides a comprehensive breakdown for every run:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <strong>Run Name:</strong> Custom or generated run identifier.
                </li>
                <li>
                  <strong>Branch &amp; Commit:</strong> Git branch name (with truncation tooltip)
                  and short commit SHA for exact code revision traceability.
                </li>
                <li>
                  <strong>Date &amp; Time:</strong> Run start timestamp.
                </li>
                <li>
                  <strong>Status Breakdown:</strong> Separate columns for Passed, Flaky, Failed,
                  Skipped, Timed Out, and Interrupted test counts, culminating in the overall Pass
                  Rate badge.
                </li>
                <li>
                  <strong>CSV Export:</strong> Click <em>Export to CSV</em> to download the tabular
                  trend dataset for custom offline reporting and spreadsheet analysis.
                </li>
              </ul>
            </div>
          </div>

          {/* Target Thresholds */}
          <div className="space-y-2 border-t border-border-default pt-4">
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Quality Target Thresholds
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-success-600 dark:text-success-500">
                  ≥ 95% Pass Rate
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Target operational health for CI/CD production deployment pipelines.
                </p>
              </div>

              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-warning-600 dark:text-warning-500">
                  85% – 94% Pass Rate
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Elevated flakiness or minor regressions requiring suite maintenance.
                </p>
              </div>

              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-danger-600 dark:text-danger-500">
                  &lt; 85% Pass Rate
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Severe pipeline instability requiring immediate developer triage.
                </p>
              </div>
            </div>
          </div>

          {/* Why & How This Trend Chart Is Useful */}
          <div className="space-y-2 border-t border-border-default pt-4">
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Why & How This Trend Is Useful
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-danger-600 dark:text-danger-400">
                  🚨 Triage & Regression Signal
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Sharp downward drops in pass rate pinpoint widespread software regressions, broken
                  API dependencies, or CI environment infrastructure outages.
                </p>
              </div>

              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-success-600 dark:text-success-500">
                  📈 Stability Slope Tracking
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Upward trend slopes demonstrate successful flaky test remediation, stabilized test
                  fixtures, and improved overall test harness reliability.
                </p>
              </div>

              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-accent-blue dark:text-accent-blue">
                  🛡️ Release Gatekeeper
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Provides engineering leads and QA managers with clear historical confidence
                  metrics before authorizing production release candidate deployments.
                </p>
              </div>
            </div>
          </div>
        </div>
      </GuideModal>

      {/* 2. Duration Trend Guide Modal */}
      <GuideModal
        isOpen={durationModalOpen}
        onClose={onCloseDurationModal}
        title="Project Duration Trend Guide"
        subtitle="Historical sequential effort duration trends and diagnostics across projects"
      >
        <div className="space-y-4 text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
          {/* Overview */}
          <div>
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Overview & Diagnostic Utility
            </h4>
            <p>
              The <strong>Project Duration Trend</strong> chart plots sequential effort duration (in
              seconds) across the 15 most recent test runs for each project, helping engineering
              teams spot performance drift, suite bloat, and compute bottlenecks over time.
            </p>
          </div>

          {/* Sequential Effort Explanation Note */}
          <div className="space-y-1.5 rounded-md border border-border-default bg-surface-100/50 p-3.5 dark:bg-surface-200/20">
            <h5 className="flex items-center gap-1.5 text-xs font-bold text-text-ink dark:text-text-on-primary">
              <span>💡</span> Sequential Effort vs. Wall-Clock Duration
            </h5>
            <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
              Each trend line tracks total <strong>sequential effort</strong> — calculated as the
              sum of all individual test durations within that project — rather than total
              wall-clock elapsed time.
            </p>
            <p className="text-[11px] leading-relaxed text-text-body-mid/90 dark:text-text-muted/90">
              <strong>Why this matters:</strong> In parallelized test runs, the cumulative
              sequential effort of a project is typically higher than the actual wall-clock
              execution time. To analyze concurrency gains and worker efficiency, check the{' '}
              <em>Execution Efficiency</em> metrics on the dashboard.
            </p>
          </div>

          {/* Interactive Chart Features & Data Table */}
          <div className="space-y-2 border-t border-border-default pt-4">
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Interactive Features & Historical Data Table
            </h4>
            <div className="space-y-2 text-xs text-text-body-mid dark:text-text-muted">
              <p>
                <strong>Hover Inspection:</strong> Hovering over chart data points or lines
                highlights that project's duration across runs and displays a tooltip with the test
                run name, start timestamp, and formatted duration per project. Hovering
                synchronously highlights the corresponding run in the table below.
              </p>
              <p>
                <strong>Expandable Data Table:</strong> Expand <em>View Trend Data</em> to inspect
                exact duration values across projects:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <strong>Run Context:</strong> Displays Run Name, Git Branch (with full branch
                  tooltip if truncated), and 7-character Git Commit hash.
                </li>
                <li>
                  <strong>Project Breakdown:</strong> Color-coded column per project matching the
                  chart palette, displaying formatted sequential effort durations.
                </li>
                <li>
                  <strong>CSV Export:</strong> Download all historical duration metrics to CSV via
                  the <em>Export to CSV</em> button.
                </li>
              </ul>
            </div>
          </div>

          {/* Diagnostic Action Items */}
          <div className="space-y-2 border-t border-border-default pt-4">
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              How to Use This Diagnostic Trend
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-warning-600 dark:text-warning-500">
                  📈 Upward Duration Spikes
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Indicates newly added heavy setup hooks, lengthy tests, unoptimized API calls, or
                  slow database migrations added in recent commits.
                </p>
              </div>

              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-accent-blue dark:text-accent-blue">
                  ⚖️ Suite Workload Balancing
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Spots slow projects holding back the entire test run, showing you where to split
                  tests or move workers to get faster feedback.
                </p>
              </div>
            </div>
          </div>
        </div>
      </GuideModal>

      {/* 3. Step Category Composition Guide Modal */}
      <GuideModal
        isOpen={stepCategoryModalOpen}
        onClose={onCloseStepCategoryModal}
        title="Step Category Composition & Trend Guide"
      >
        <div className="space-y-4 text-xs text-text-body-mid dark:text-text-muted">
          <div>
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Overview
            </h4>
            <p>
              This chart categorizes the automated steps that were actually executed in your
              Playwright test runs. It measures executed work, not declared test composition: only
              steps that began running are counted, and each test is counted once, from its final
              attempt.
            </p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4">
              <li>
                Steps a test never reaches are not counted: a test with 10 steps that always fails
                at step 5 contributes only 5.
              </li>
              <li>
                Retries are not double-counted: only the final attempt's steps are tallied. Steps
                from earlier failed attempts are shown under the test's failed attempts but are
                excluded from these totals.
              </li>
              <li>
                The trend covers the 15 most recent runs; the summary cards above the chart show the
                current run's per-category breakdown (Waits above 15% is highlighted).
              </li>
            </ul>
          </div>
          <div>
            <h4 className="mb-2 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Step Categories
            </h4>
            <div className="space-y-3">
              {STEP_CATEGORIES.map((cat) => (
                <div
                  key={cat.key}
                  className="rounded-md border border-border-default bg-surface-100/50 p-2.5 dark:bg-surface-200/20"
                >
                  <div className="mb-1 flex items-center gap-2">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                      {cat.label}
                    </span>
                  </div>
                  <p className="text-xs text-text-body-mid dark:text-text-muted">
                    {cat.description}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* View Modes Explanation */}
          <div className="space-y-2 border-t border-border-default pt-4">
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              View Modes (% Normalized vs. Step Count)
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                  % Normalized View
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Displays the relative percentage (0%–100%) contribution of each step category for
                  every run. This normalizes for changes in test suite size so you can compare
                  relative test composition over time.
                </p>
              </div>
              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                  Step Count View
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Displays the absolute number of steps executed per category in each run. This
                  helps track total step volume expansion and absolute execution scale across test
                  runs.
                </p>
              </div>
            </div>
          </div>

          {/* Interactive Chart Features & Data Table */}
          <div className="space-y-2 border-t border-border-default pt-4">
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Interactive Features & Historical Data Table
            </h4>
            <div className="space-y-2 text-xs text-text-body-mid dark:text-text-muted">
              <p>
                <strong>Interactive Hover &amp; Tooltip:</strong> Hovering over any stacked bar
                section displays a tooltip showing the test run name, timestamp, and a breakdown of
                executed steps alongside their relative percentage share. Hovering synchronously
                highlights that run in the data table below.
              </p>
              <p>
                <strong>Interactive Legend:</strong> Click any category in the chart legend below to
                hide or show its bars (at least one category must remain visible).
              </p>
              <p>
                <strong>Expandable Data Table:</strong> Expand <em>View Trend Data</em> to view full
                per-run details:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <strong>Run Context:</strong> Displays Run Name, Git Branch (with truncation
                  tooltip), and 7-character Git Commit hash.
                </li>
                <li>
                  <strong>Dynamic Category Columns:</strong> In <em>% Normalized</em> mode, columns
                  display percentage shares with counts in parentheses. In <em>Step Count</em> mode,
                  columns show raw counts with percentages in parentheses.
                </li>
                <li>
                  <strong>Total Steps &amp; Export:</strong> Includes a right-aligned Total Steps
                  column and an <em>Export to CSV</em> button for exporting all categorized step
                  data.
                </li>
              </ul>
            </div>
          </div>

          {/* Why & How This Trend Chart Is Useful */}
          <div className="space-y-2 border-t border-border-default pt-4">
            <h4 className="mb-1 text-sm font-bold text-text-ink dark:text-text-on-primary">
              Why & How This Trend Chart Is Useful
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-warning-600 dark:text-warning-500">
                  ⚡ Flakiness & Overhead
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Spikes in <strong>Waits &amp; Sync</strong> steps highlight dynamic wait patching
                  or flaky test practices.
                </p>
              </div>
              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-success-600 dark:text-success-500">
                  🎯 Assertion Rigor
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Tracks whether new tests validate application state or spend excessive time
                  navigating without assertion density.
                </p>
              </div>
              <div className="space-y-1 rounded-md border border-border-default bg-surface-100/50 p-3 dark:bg-surface-200/20">
                <span className="text-xs font-bold text-text-ink dark:text-text-on-primary">
                  🛠️ Fixture Maintenance
                </span>
                <p className="text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
                  Ensures setup hooks (`beforeEach`, auth setup) remain lightweight over time
                  without consuming runtime.
                </p>
              </div>
            </div>
          </div>
        </div>
      </GuideModal>
    </>
  );
}
