import { Fragment } from 'react';
import type { ReactNode } from 'react';
import type { ResultSummary, TestSuite } from '@zen-reports/zen-core/browser';
import { formatDuration } from '@zen-reports/zen-core/browser';
import { computeStatusPercentages } from '@zen-reports/zen-core/browser';
import PassRateRing from './PassRateRing';

/**
 * Derives a stable `data-testid` for a status breakdown value element.
 *
 * @param label - Human-readable status label (e.g., "Timed Out").
 * @returns Test id such as `status-value-timed-out`.
 */
function statusValueTestId(label: string): string {
  return `status-value-${label.toLowerCase().replace(/\s+/g, '-')}`;
}

export interface TestResultsHeroProps {
  summary: ResultSummary;
  suites: TestSuite[];
}

interface ResultBreakdownItem {
  label: string;
  subTitle?: string;
  value: number;
  pct: number;
  barColor: string;
  icon: ReactNode;
}

/**
 * Renders executive dashboard summary hero card including metadata strip,
 * pass rate gauge ring, progress breakdown bar, and 6-status outcome cards.
 *
 * @param props - Component props containing summary metrics and suites array.
 * @returns React functional component rendering the test results hero section.
 */
export default function TestResultsHero({ summary, suites }: TestResultsHeroProps) {
  const statusPercents = computeStatusPercentages(summary);
  const isParallel = Boolean(summary.workers && summary.workers > 1);

  const items: ResultBreakdownItem[] = [
    {
      label: 'Passed',
      subTitle: 'First Run',
      value: summary.passed,
      pct: statusPercents.passed,
      barColor: 'var(--color-status-chart-passed)',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      ),
    },
    {
      label: 'Flaky',
      subTitle: 'Recovered',
      value: summary.flaky ?? 0,
      pct: statusPercents.flaky,
      barColor: 'var(--color-status-chart-flaky)',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
          />
        </svg>
      ),
    },
    {
      label: 'Failed',
      value: summary.failed,
      pct: statusPercents.failed,
      barColor: 'var(--color-status-chart-failed)',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      ),
    },
    {
      label: 'Timed Out',
      value: summary.timedOut,
      pct: statusPercents.timedOut,
      barColor: 'var(--color-status-chart-timed-out)',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
          />
        </svg>
      ),
    },
    {
      label: 'Interrupted',
      value: summary.interrupted ?? 0,
      pct: statusPercents.interrupted,
      barColor: 'var(--color-status-chart-interrupted)',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636"
          />
        </svg>
      ),
    },
    {
      label: 'Skipped',
      value: summary.skipped,
      pct: statusPercents.skipped,
      barColor: 'var(--color-status-chart-skipped)',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14" />
        </svg>
      ),
    },
  ];

  return (
    <div className="w-full rounded-md border border-border-default bg-surface-50 p-5 shadow-xs">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-stretch">
        {/* Left Side: Pass Rate Gauge */}
        <div className="flex flex-col items-center justify-between border-b border-border-default pb-5 lg:w-64 lg:border-r lg:border-b-0 lg:pr-6 lg:pb-0 dark:border-white/15">
          <PassRateRing
            passRate={statusPercents.passRate}
            cleanPassed={summary.passed}
            flakyCount={summary.flaky ?? 0}
            total={summary.total}
          />
        </div>

        {/* Right Side: Integrated Unbordered Metadata Strip + Execution Breakdown */}
        <div className="flex flex-1 flex-col justify-between">
          {/* Integrated Test Run Info Header */}
          <div
            data-testid="test-run-info"
            className="mb-2 space-y-1.5 border-b border-border-default pb-2.5 dark:border-white/15"
          >
            <div className="flex items-center">
              <h3 className="text-base font-semibold text-text-ink dark:text-text-on-primary">
                Test Run Info
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-text-body-mid dark:text-text-muted">
                  Duration:
                </span>
                <span className="text-sm font-extrabold text-text-ink dark:text-text-on-primary">
                  {formatDuration(summary.duration)}
                </span>
              </div>

              <div className="h-3.5 w-px bg-border-default dark:bg-white/20" />

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-text-body-mid dark:text-text-muted">
                  Projects:
                </span>
                <span className="text-sm font-extrabold text-text-ink dark:text-text-on-primary">
                  {summary.numberOfProjects}
                </span>
              </div>

              <div className="h-3.5 w-px bg-border-default dark:bg-white/20" />

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-text-body-mid dark:text-text-muted">
                  Files:
                </span>
                <span className="text-sm font-extrabold text-text-ink dark:text-text-on-primary">
                  {suites.length}
                </span>
              </div>

              <div className="h-3.5 w-px bg-border-default dark:bg-white/20" />

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-text-body-mid dark:text-text-muted">
                  Tests:
                </span>
                <span className="text-sm font-extrabold text-text-ink dark:text-text-on-primary">
                  {summary.total}
                </span>
              </div>

              {summary.testEnvironment && (
                <>
                  <div className="h-3.5 w-px bg-border-default dark:bg-white/20" />
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-text-body-mid dark:text-text-muted">
                      Test Environment:
                    </span>
                    <span className="text-sm font-extrabold text-text-ink dark:text-text-on-primary">
                      {summary.testEnvironment}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-text-body-mid dark:text-text-muted">
                  Workers:
                </span>
                <span className="font-semibold text-text-body-mid dark:text-text-muted">
                  {isParallel ? `${summary.workers} Workers` : '1 Worker'}
                </span>
              </div>

              {[
                ...(summary.playwrightVersion
                  ? [{ label: 'Playwright', value: `v${summary.playwrightVersion}` }]
                  : []),
                ...(summary.vitestVersion
                  ? [{ label: 'Vitest', value: `v${summary.vitestVersion}` }]
                  : []),
                ...(summary.osName ? [{ label: 'OS', value: summary.osName }] : []),
              ].map(({ label, value }) => (
                <Fragment key={label}>
                  <div className="h-3 w-px bg-border-default/70 dark:bg-white/10" />
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-text-body-mid dark:text-text-muted">
                      {label}:
                    </span>
                    <span className="font-semibold text-text-body-mid dark:text-text-muted">
                      {value}
                    </span>
                  </div>
                </Fragment>
              ))}
            </div>
          </div>

          {/* Bottom Section: Breakdown Header + Progress Bar + 5 Status Cards Grid */}
          <div className="mt-auto space-y-3.5">
            {/* Header row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-text-ink dark:text-text-on-primary">
                  Test Results & Breakdown
                </h3>
                <p className="text-xs text-text-body-mid dark:text-text-muted">
                  Distribution across {summary.total} total test case execution outcomes
                </p>
              </div>
            </div>

            {/* Multi-segmented Progress Bar */}
            <div className="flex h-6 w-full overflow-hidden rounded-full bg-surface-200 dark:bg-surface-200">
              {items.map((item) =>
                item.pct > 0 ? (
                  <div
                    key={item.label}
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${item.pct}%`,
                      backgroundColor: item.barColor,
                    }}
                    title={`${item.label}: ${item.value} (${item.pct}%)`}
                  />
                ) : null
              )}
            </div>

            {/* 6 Status Cards Grid */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {items.map((item) => (
                <div
                  key={item.label}
                  className="flex flex-col justify-between rounded-md border bg-surface-50/50 p-2 shadow-2xs sm:p-2.5 dark:bg-surface-100/40"
                  style={{
                    borderColor: `color-mix(in srgb, ${item.barColor} 30%, transparent)`,
                  }}
                >
                  <div className="flex items-start justify-between gap-1 text-xs font-semibold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate">{item.label}</span>
                      {item.subTitle ? (
                        <span className="truncate text-[10px] leading-tight font-normal tracking-normal lowercase opacity-70">
                          ({item.subTitle})
                        </span>
                      ) : (
                        <span className="invisible text-[10px] leading-tight select-none">
                          &nbsp;
                        </span>
                      )}
                    </div>
                    <span className="mt-0.5 shrink-0" style={{ color: item.barColor }}>
                      {item.icon}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-1">
                    <span
                      data-testid={statusValueTestId(item.label)}
                      className="truncate text-xl font-bold sm:text-2xl"
                      style={{ color: item.barColor }}
                    >
                      {item.value}
                    </span>
                    <span className="shrink-0 text-xs font-medium text-text-body-mid dark:text-text-muted">
                      {item.pct}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
