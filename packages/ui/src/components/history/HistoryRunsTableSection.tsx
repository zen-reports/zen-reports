import { useEffect, useMemo, useState } from 'react';
import { PaginationFooter } from '@/components/pagination/PaginationFooter';
import { usePagination } from '@/components/pagination/usePagination';
import {
  ColumnDef,
  DataTable,
  ExportCsvButton,
  exportColumnsToCsv,
} from '@/components/shared/DataTable';
import { PassRateBadge } from '@/components/shared/PassRateBadge';
import { StatusCountBadge } from '@/components/shared/StatusCountBadge';
import DateFilterControl, { type DateFilterRange } from '@/components/shared/DateFilterControl';
import LearnMoreButton from '@/components/shared/LearnMoreButton';
import SearchInput from '@/components/shared/SearchInput';
import type { HistoryRun } from '@zen-reports/zen-core/browser';
import { formatDateLocal, formatDuration } from '@zen-reports/zen-core/browser';
import { generateExportFilename } from '@zen-reports/zen-core/browser';
import { computePassRate } from '@zen-reports/zen-core/browser';

export interface HistoryRunsTableSectionProps {
  runs: HistoryRun[];
  availableTimestamps: string[];
  onOpenGuide: () => void;
  onSelectRun?: (runId: string) => void;
  selectedRunId?: string | null;
}

const sectionClass =
  'overflow-hidden rounded-md bg-surface-50 border border-border-default shadow-xs p-4';
const headingClass = 'text-lg font-bold text-text-ink dark:text-text-on-primary';

export function HistoryRunsTableSection({
  runs: rawRuns,
  availableTimestamps,
  onOpenGuide,
  onSelectRun,
  selectedRunId,
}: HistoryRunsTableSectionProps) {
  const [filterRange, setFilterRange] = useState<DateFilterRange>({
    fromTimestamp: null,
    toTimestamp: null,
    label: null,
  });
  const [runSearchTerm, setRunSearchTerm] = useState('');

  const isFiltered = Boolean(filterRange.fromTimestamp || filterRange.toTimestamp);

  const filteredRuns = useMemo(() => {
    return rawRuns.filter((run) => {
      const runTime = new Date(run.started_at).getTime();
      if (filterRange.fromTimestamp && runTime < filterRange.fromTimestamp) return false;
      if (filterRange.toTimestamp && runTime > filterRange.toTimestamp) return false;

      if (runSearchTerm.trim()) {
        const query = runSearchTerm.trim().toLowerCase();
        const nameMatch = Boolean(run.run_name && run.run_name.toLowerCase().includes(query));
        const branchMatch = Boolean(run.git_branch && run.git_branch.toLowerCase().includes(query));
        const executorMatch = Boolean(
          (run.executor_name && run.executor_name.toLowerCase().includes(query)) ||
          (run.executor_email && run.executor_email.toLowerCase().includes(query))
        );
        const commitMatch = Boolean(
          (run.git_commit && run.git_commit.toLowerCase().startsWith(query)) ||
          (run.git_commit_full && run.git_commit_full.toLowerCase().startsWith(query))
        );

        if (!nameMatch && !branchMatch && !commitMatch && !executorMatch) {
          return false;
        }
      }

      return true;
    });
  }, [rawRuns, filterRange, runSearchTerm]);

  const runs = useMemo(() => [...filteredRuns].reverse(), [filteredRuns]);
  const runsPag = usePagination(runs.length, 10);

  // Automatically navigate to the page containing the selected run when selectedRunId changes
  const { pageSize, setPage } = runsPag;
  useEffect(() => {
    if (!selectedRunId || runs.length === 0) return;
    const activeIndex = runs.findIndex((r) => r.run_id === selectedRunId);
    if (activeIndex !== -1) {
      const targetPage = Math.floor(activeIndex / pageSize) + 1;
      setPage(targetPage);
    }
  }, [selectedRunId, runs, pageSize, setPage]);

  const runColumns: ColumnDef<(typeof runs)[0]>[] = useMemo(
    () => [
      {
        key: 'run_name',
        header: 'Run Name',
        className: 'font-bold text-text-ink dark:text-text-on-primary',
        cell: (run) => run.run_name,
        csvValue: (run) => run.run_name,
      },
      {
        key: 'executor',
        header: 'Executed By',
        className: 'font-medium text-text-body-mid dark:text-text-muted',
        cell: (run) => {
          const display = run.executor_name || run.executor_email;
          if (!display) {
            return <span className="text-text-muted/60">—</span>;
          }
          const tooltip =
            run.executor_name && run.executor_email
              ? `${run.executor_name} <${run.executor_email}>`
              : display;
          return (
            <span className="inline-block max-w-36 truncate align-bottom" title={tooltip}>
              {display}
            </span>
          );
        },
        csvValue: (run) => run.executor_name || run.executor_email || '',
      },
      {
        key: 'branch',
        header: 'Branch',
        className: 'text-text-body-mid dark:text-text-muted',
        cell: (run) => {
          if (!run.git_branch) {
            return <span className="text-text-muted-soft dark:text-text-muted">—</span>;
          }
          return (
            <span
              className="block max-w-36 truncate"
              title={`Branch: ${run.git_branch}${run.git_commit ? ` (${run.git_commit})` : ''}`}
            >
              {run.git_branch}
            </span>
          );
        },
        csvValue: (run) => run.git_branch ?? '',
      },
      {
        key: 'mode',
        header: 'Mode',
        className: 'font-medium text-text-body-mid dark:text-text-muted',
        cell: (run) => {
          const isSerial = !run.run_workers || run.run_workers <= 1;
          const shortLabel = isSerial ? 'Serial (1w)' : `Parallel (${run.run_workers}w)`;
          const fullLabel = isSerial ? 'Serial, 1 worker' : `Parallel, ${run.run_workers} workers`;
          return <span title={fullLabel}>{shortLabel}</span>;
        },
        csvValue: (run) =>
          !run.run_workers || run.run_workers <= 1
            ? 'Serial'
            : `Parallel, ${run.run_workers} workers`,
      },
      {
        key: 'started_at',
        header: (
          <span className="inline-flex items-center gap-1.5">
            <span>Start Time</span>
            {isFiltered && (
              <span
                className="inline-flex items-center gap-1 rounded bg-success-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-success-600 dark:bg-success-500/20 dark:text-success-400"
                title="Date range filter active on this column"
              >
                Filtered
              </span>
            )}
          </span>
        ),
        headerLabel: 'Start Time',
        cell: (run) => formatDateLocal(run.started_at),
        csvValue: (run) => formatDateLocal(run.started_at),
      },
      {
        key: 'duration',
        header: 'Duration',
        align: 'right',
        cell: (run) => formatDuration(run.run_duration_ms),
        csvValue: (run) => formatDuration(run.run_duration_ms),
      },
      {
        key: 'time_saved',
        header: 'Time Saved',
        align: 'right',
        cell: (run) => {
          const isParallel = Boolean(run.run_workers && run.run_workers > 1);
          const seqMs = run.run_sequential_duration_ms;
          const parMs = run.run_duration_ms;
          const hasSeqData = seqMs != null;
          const hasSavings = isParallel && hasSeqData && seqMs > parMs;
          const isOverhead = isParallel && hasSeqData && parMs > seqMs && seqMs > 0;
          const savedMs = hasSavings ? seqMs - parMs : 0;
          const overheadMs = isOverhead ? parMs - seqMs : 0;
          const speedupRatio = seqMs && seqMs > 0 ? seqMs / Math.max(1, parMs) : 1;
          const speedup = speedupRatio.toFixed(1);

          if (!isParallel)
            return <span className="text-text-body-mid dark:text-text-muted">0s</span>;
          if (!hasSeqData)
            return (
              <span
                title="Sequential duration data not available for this run"
                className="text-text-body-mid dark:text-text-muted"
              >
                —
              </span>
            );
          if (hasSavings)
            return (
              <span className="font-bold whitespace-nowrap text-success-600 dark:text-success-500">
                ⚡ {formatDuration(savedMs)} ({speedup}x)
              </span>
            );
          if (isOverhead)
            return (
              <span className="font-semibold whitespace-nowrap text-amber-600 dark:text-amber-500">
                ⚠️ +{formatDuration(overheadMs)} ({speedup}x)
              </span>
            );
          return <span className="text-text-body-mid dark:text-text-muted">0s</span>;
        },
        csvValue: (run) => {
          const isParallel = Boolean(run.run_workers && run.run_workers > 1);
          const seqMs = run.run_sequential_duration_ms;
          const parMs = run.run_duration_ms;
          const hasSeqData = seqMs != null;
          const hasSavings = isParallel && hasSeqData && seqMs > parMs;
          const isOverhead = isParallel && hasSeqData && parMs > seqMs && seqMs > 0;
          const savedMs = hasSavings ? seqMs - parMs : 0;
          const overheadMs = isOverhead ? parMs - seqMs : 0;
          const speedupRatio = seqMs && seqMs > 0 ? seqMs / Math.max(1, parMs) : 1;
          const speedup = speedupRatio.toFixed(1);

          if (!isParallel) return '0s';
          if (!hasSeqData) return '-';
          if (hasSavings) return `${formatDuration(savedMs)} (${speedup}x)`;
          if (isOverhead) return `+${formatDuration(overheadMs)} (${speedup}x)`;
          return '0s';
        },
      },
      {
        key: 'files',
        header: 'Files',
        align: 'center',
        className: 'font-medium',
        cell: (run) => run.run_files ?? '—',
        csvValue: (run) => run.run_files ?? '',
      },
      {
        key: 'total',
        header: 'Tests',
        align: 'center',
        className: 'font-medium',
        cell: (run) =>
          run.run_total === 0 ? (
            <StatusCountBadge count={0} type="failed" showZeroBadge={true} />
          ) : (
            run.run_total
          ),
        csvValue: (run) => run.run_total,
      },
      {
        key: 'passed',
        header: 'Passed',
        align: 'center',
        cell: (run) => <StatusCountBadge count={run.run_passed} type="passed" />,
        csvValue: (run) => run.run_passed,
      },
      {
        key: 'flaky',
        header: 'Flaky',
        align: 'center',
        cell: (run) => <StatusCountBadge count={run.run_flaky ?? 0} type="flaky" />,
        csvValue: (run) => run.run_flaky ?? 0,
      },
      {
        key: 'failed',
        header: 'Failed',
        align: 'center',
        cell: (run) => <StatusCountBadge count={run.run_failed} type="failed" />,
        csvValue: (run) => run.run_failed,
      },
      {
        key: 'skipped',
        header: 'Skipped',
        align: 'center',
        cell: (run) => <StatusCountBadge count={run.run_skipped} type="skipped" />,
        csvValue: (run) => run.run_skipped,
      },
      {
        key: 'timed_out',
        header: 'Timed Out',
        align: 'center',
        cell: (run) => <StatusCountBadge count={run.run_timed_out} type="timedOut" />,
        csvValue: (run) => run.run_timed_out,
      },
      {
        key: 'interrupted',
        header: 'Interrupted',
        align: 'center',
        cell: (run) => <StatusCountBadge count={run.run_interrupted} type="interrupted" />,
        csvValue: (run) => run.run_interrupted,
      },
      {
        key: 'pass_rate',
        header: 'Pass Rate',
        align: 'right',
        cell: (run) => {
          const passRate = computePassRate({
            total: run.run_total,
            passed: run.run_passed,
            flaky: run.run_flaky ?? 0,
            failed: run.run_failed,
            timedOut: run.run_timed_out,
            skipped: run.run_skipped,
            interrupted: run.run_interrupted,
            duration: run.run_duration_ms,
          });
          return <PassRateBadge passRate={passRate} />;
        },
        csvValue: (run) => {
          const passRate = computePassRate({
            total: run.run_total,
            passed: run.run_passed,
            flaky: run.run_flaky ?? 0,
            failed: run.run_failed,
            timedOut: run.run_timed_out,
            skipped: run.run_skipped,
            interrupted: run.run_interrupted,
            duration: run.run_duration_ms,
          });
          return `${passRate}%`;
        },
      },
      {
        key: 'actions',
        header: 'Report',
        align: 'center',
        cell: (run) => {
          const isCurrent = selectedRunId === run.run_id;
          if (isCurrent) {
            return (
              <span
                title="Currently viewing this run"
                className="inline-flex size-6 items-center justify-center text-text-muted-soft dark:text-text-muted"
              >
                <svg
                  className="size-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth="2"
                  stroke="currentColor"
                >
                  <path d="M2.061 12.358a1 1 0 0 1 0-.716C3.583 7.96 6.27 6 12 6c5.73 0 8.417 1.96 9.939 5.642a1 1 0 0 1 0 .716C20.417 16.04 17.73 18 12 18c-5.73 0-8.417-1.96-9.939-5.642Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </span>
            );
          }
          return (
            <button
              type="button"
              onClick={() => onSelectRun?.(run.run_id)}
              title={`Switch to ${run.run_name}`}
              aria-label={`Switch to ${run.run_name}`}
              className="inline-flex size-6 items-center justify-center rounded-md border border-border-default bg-surface-100 text-accent-blue shadow-2xs transition-colors hover:bg-surface-200 focus:ring-2 focus:ring-success-500 focus:outline-none dark:bg-surface-200 dark:hover:bg-surface-100"
            >
              <svg
                className="size-4"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth="2"
                stroke="currentColor"
              >
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </button>
          );
        },
        csvValue: () => '',
      },
    ],
    [isFiltered, selectedRunId, onSelectRun]
  );

  const pageRuns = runs.slice(runsPag.start, runsPag.start + runsPag.pageSize);

  return (
    <section className={sectionClass}>
      <div className="border-b border-border-default pb-3">
        <div className="flex items-center gap-3">
          <h2 className={headingClass}>Execution Runs History</h2>
          <LearnMoreButton onClick={onOpenGuide} />
        </div>
        <p className="mt-1 text-xs text-text-body-mid dark:text-text-muted">
          Audit log of recorded test runs with performance, duration, and outcome metrics
        </p>
      </div>

      {rawRuns.length > 0 && (
        <div className="flex flex-col gap-3 border-b border-border-default py-3">
          <DateFilterControl
            onFilterChange={(range) => {
              setFilterRange(range);
              runsPag.setPage(1);
            }}
            availableTimestamps={availableTimestamps}
          />
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <SearchInput
              value={runSearchTerm}
              onChange={(val) => {
                setRunSearchTerm(val);
                runsPag.setPage(1);
              }}
              placeholder="Search test runs by name, branch, or commit..."
              className="w-full sm:w-80 md:w-96"
            />
            {runs.length > 0 && (
              <ExportCsvButton
                onClick={() =>
                  exportColumnsToCsv(
                    () =>
                      generateExportFilename('test_runs_history', {
                        dateRange: filterRange,
                        searchTerm: runSearchTerm,
                      }),
                    runs,
                    runColumns
                  )
                }
                count={runs.length}
              />
            )}
          </div>
        </div>
      )}

      <DataTable
        data={pageRuns}
        columns={runColumns}
        getRowKey={(run) => run.run_id}
        getRowClassName={(run) =>
          selectedRunId === run.run_id
            ? 'bg-accent-blue/5 dark:bg-accent-blue/10 border-l-4 border-l-accent-blue'
            : ''
        }
        exportFilename={() =>
          generateExportFilename('test_runs_history', {
            dateRange: filterRange,
            searchTerm: runSearchTerm,
          })
        }
        fullData={runs}
        hideExportButton
        className="mt-4"
        emptyMessage={
          <div className="py-16 text-center text-text-body-mid dark:text-text-muted">
            <p className="text-base font-semibold">No matching test runs found</p>
            <p className="mt-1 text-xs text-text-muted-soft">
              Try adjusting or clearing your date range or search filter criteria.
            </p>
          </div>
        }
      />

      <PaginationFooter
        label="runs"
        total={runs.length}
        start={runsPag.start}
        pageLength={pageRuns.length}
        currentPage={runsPag.currentPage}
        totalPages={runsPag.totalPages}
        onPageChange={runsPag.setPage}
        pageSize={runsPag.pageSize}
        onPageSizeChange={runsPag.changePageSize}
        pageSizeId="runs-page-size"
      />
    </section>
  );
}
