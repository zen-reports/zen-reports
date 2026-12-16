import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import BaseModal from '@/components/shared/BaseModal';
import CurrentRunMissingNotice from '@/components/shared/CurrentRunMissingNotice';
import ProjectFilterDropdown from '@/components/shared/ProjectFilterDropdown';
import SearchInput from '@/components/shared/SearchInput';
import { PassRateBadge } from '@/components/shared/PassRateBadge';
import Kbd from '@/components/shared/Kbd';
import { usePagination } from '@/components/pagination/usePagination';
import { PaginationFooter } from '@/components/pagination/PaginationFooter';
import type { HistoryRun, RemoteProjectSummary } from '@zen-reports/zen-core/browser';
import { formatDate, formatDuration, computePassRate } from '@zen-reports/zen-core/browser';

export interface RunSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  runs: HistoryRun[];
  currentRunId: string | null;
  onSelectRun: (runId: string) => void;
  onActiveRunSelected?: (run: HistoryRun) => void;
  projects?: RemoteProjectSummary[];
  selectedProjectId?: string;
  onSelectProject?: (projectId: string) => void;
  historyError?: string | null;
}

/**
 * Modal dialog for searching and switching between historical test execution runs.
 *
 * @param props - Component properties for the Run Switcher modal.
 * @param props.isOpen - Whether the modal dialog is currently visible.
 * @param props.onClose - Callback triggered when the modal is requested to close.
 * @param props.runs - List of historical execution runs available to switch to.
 * @param props.currentRunId - Unique identifier of the currently active test run.
 * @param props.onSelectRun - Callback triggered when the user switches to a run.
 * @param props.onActiveRunSelected - Optional callback triggered when the user selects the currently active run.
 * @param props.projects - Optional list of projects available to filter runs by; the filter row is hidden when empty.
 * @param props.selectedProjectId - Currently selected project id, or an empty string to show all projects.
 * @param props.onSelectProject - Optional callback triggered when the user picks a project to filter by.
 * @param props.historyError - Optional remote history error message (e.g., 403 project scope error).
 * @returns The rendered modal element, or null if isOpen is false.
 */
export default function RunSwitcherModal({
  isOpen,
  onClose,
  runs,
  currentRunId,
  onSelectRun,
  onActiveRunSelected,
  projects = [],
  selectedProjectId = '',
  onSelectProject,
  historyError = null,
}: RunSwitcherModalProps) {
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [searchTerm, setSearchTerm] = useState('');
  const modalContainerRef = useRef<HTMLDivElement>(null);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setSearchTerm('');
    }
  }
  const projectMap = useMemo(() => {
    const map = new Map<string, RemoteProjectSummary>();
    for (const p of projects) {
      map.set(p.projectId, p);
    }
    return map;
  }, [projects]);

  const latestRunId = useMemo(() => {
    if (runs.length === 0) return null;
    return runs[runs.length - 1].run_id;
  }, [runs]);

  const isCurrentRunMissing = useMemo(
    () => runs.length > 0 && (!currentRunId || !runs.some((r) => r.run_id === currentRunId)),
    [runs, currentRunId]
  );

  // Runs in reverse chronological order (newest first), with active run pinned to the very top
  const orderedRuns = useMemo(() => {
    const list = [...runs].reverse();
    if (!currentRunId) return list;

    const activeIdx = list.findIndex((r) => r.run_id === currentRunId);
    if (activeIdx <= 0) return list;

    const [activeRun] = list.splice(activeIdx, 1);
    return [activeRun, ...list];
  }, [runs, currentRunId]);

  const filteredRuns = useMemo(() => {
    if (!searchTerm.trim()) return orderedRuns;
    const query = searchTerm.trim().toLowerCase();

    return orderedRuns.filter((r) => {
      const nameMatch = Boolean(r.run_name && r.run_name.toLowerCase().includes(query));
      if (nameMatch) return true;

      const branchMatch = Boolean(r.git_branch && r.git_branch.toLowerCase().includes(query));
      if (branchMatch) return true;

      const commitMatch = Boolean(
        (r.git_commit && r.git_commit.toLowerCase().startsWith(query)) ||
        (r.git_commit_full && r.git_commit_full.toLowerCase().startsWith(query))
      );
      if (commitMatch) return true;

      if (!r.started_at) return false;

      try {
        const d = new Date(r.started_at);
        if (isNaN(d.getTime())) return false;

        const monthShort = d.toLocaleDateString('en-US', { month: 'short' }).toLowerCase(); // "nov"
        const monthLong = d.toLocaleDateString('en-US', { month: 'long' }).toLowerCase(); // "november"
        const dayStr = String(d.getDate()); // "3"
        const dayPadded = dayStr.padStart(2, '0'); // "03"
        const yearStr = String(d.getFullYear()); // "2026"

        const monthMatch = monthShort.startsWith(query) || monthLong.startsWith(query);
        const dayMatch = dayStr === query || dayPadded === query;
        const yearMatch = yearStr.startsWith(query) && query.length >= 2;

        return monthMatch || dayMatch || yearMatch;
      } catch {
        return false;
      }
    });
  }, [orderedRuns, searchTerm]);

  const pagination = usePagination(filteredRuns.length, 5);
  const pagedRuns = filteredRuns.slice(pagination.start, pagination.start + pagination.pageSize);

  const modalShortcuts = useMemo(() => {
    // When the first row is the currently active/viewing run, shortcuts [1]-[4] select the other switchable runs
    const switchableRunsCount = pagedRuns.filter((r) => r.run_id !== currentRunId).length;
    const list = [];
    if (switchableRunsCount > 0) {
      let keyDesc: string | string[];
      if (switchableRunsCount === 1) {
        keyDesc = '1';
      } else if (switchableRunsCount === 2) {
        keyDesc = ['1', '2'];
      } else if (switchableRunsCount === 3) {
        keyDesc = ['1', '2', '3'];
      } else {
        keyDesc = ['1', '…', String(switchableRunsCount)];
      }

      list.push({
        keyDesc,
        label: 'select run',
      });
    }
    list.push({ keyDesc: 'L', label: 'latest run' }, { keyDesc: 'F', label: 'search' });
    if (filteredRuns.length > pagination.pageSize) {
      list.push(
        { keyDesc: ['P', '←'], label: 'previous page' },
        { keyDesc: ['N', '→'], label: 'next page' }
      );
    }
    return list;
  }, [pagedRuns, currentRunId, filteredRuns.length, pagination.pageSize]);

  const handleSelect = useCallback(
    (runId: string) => {
      setSearchTerm('');
      pagination.setPage(1);
      onSelectRun(runId);
      onClose();
    },
    [onSelectRun, onClose, pagination]
  );

  // Local keyboard shortcuts inside RunSwitcherModal:
  // 'f' -> focus search input
  // 'l' -> jump to latest run
  // 'p' -> previous page
  // 'n' -> next page
  // '1'-'5' -> select run by position on current page
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Do not intercept if typing inside an input/textarea/editable element
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        e.stopPropagation();
        const searchInput = modalContainerRef.current?.querySelector<HTMLInputElement>(
          'input[data-search-input="true"]'
        );
        if (searchInput) {
          searchInput.focus();
          searchInput.select();
        }
      } else if (key === 'l') {
        if (latestRunId) {
          e.preventDefault();
          e.stopPropagation();
          if (latestRunId === currentRunId) {
            const activeRun = runs.find((r) => r.run_id === latestRunId);
            if (activeRun) {
              onActiveRunSelected?.(activeRun);
            }
            onClose();
          } else {
            handleSelect(latestRunId);
          }
        }
      } else if (['1', '2', '3', '4', '5'].includes(key)) {
        const pressedNum = parseInt(key, 10);
        // Find which run on the current page corresponds to this shortcut number
        // Only non-current (switchable) runs are assigned 1, 2, 3...
        const switchableRunsOnPage = pagedRuns.filter((r) => r.run_id !== currentRunId);
        const targetRun = switchableRunsOnPage[pressedNum - 1];

        if (targetRun) {
          e.preventDefault();
          e.stopPropagation();
          handleSelect(targetRun.run_id);
        } else if (pressedNum === 1 && pagedRuns.some((r) => r.run_id === currentRunId)) {
          // If 1 was pressed and current run is on page with no shortcut (or user pressed 1 thinking it was row 1), show toast without closing
          const activeRun = runs.find((r) => r.run_id === currentRunId);
          if (activeRun) {
            e.preventDefault();
            e.stopPropagation();
            onActiveRunSelected?.(activeRun);
          }
        }
      } else if (e.key === 'ArrowLeft' || key === 'p') {
        e.preventDefault();
        e.stopPropagation();
        pagination.setPage(Math.max(1, pagination.currentPage - 1));
      } else if (e.key === 'ArrowRight' || key === 'n') {
        e.preventDefault();
        e.stopPropagation();
        pagination.setPage(Math.min(pagination.totalPages, pagination.currentPage + 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    pagination,
    latestRunId,
    currentRunId,
    handleSelect,
    pagedRuns,
    runs,
    onActiveRunSelected,
    onClose,
  ]);

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <span>Switch Execution Run</span>
          <span className="rounded-full border border-border-default bg-surface-200 px-2 py-0.5 text-xs font-semibold text-text-body-mid">
            {runs.length} runs
          </span>
        </div>
      }
      subtitle="Select a previous test execution to view its complete dashboard, test suites, failures, and attachments."
      maxWidthClass="max-w-[52rem]"
      shortcuts={modalShortcuts}
    >
      <div ref={modalContainerRef} className="space-y-4">
        {historyError && (
          <div
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            <span className="font-semibold">Remote history unavailable: </span>
            <span>{historyError}</span>
          </div>
        )}
        {isCurrentRunMissing && <CurrentRunMissingNotice className="rounded-lg px-3 py-2" />}
        {/* Search & Project Filter */}
        <div className="flex items-center justify-between gap-3">
          <SearchInput
            value={searchTerm}
            onChange={(val) => {
              setSearchTerm(val);
              pagination.setPage(1);
            }}
            placeholder="Search runs by name, date, branch, or commit..."
            className="min-w-0 flex-1"
          />

          {projects.length > 1 && (
            <ProjectFilterDropdown
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(projectId) => {
                onSelectProject?.(projectId);
                pagination.setPage(1);
              }}
            />
          )}
        </div>

        {/* Runs List Table */}
        <div className="overflow-hidden rounded-md border border-border-default bg-canvas shadow-xs">
          <div className="max-h-[50vh] divide-y divide-border-default overflow-y-auto">
            {pagedRuns.length === 0 ? (
              <div className="p-8 text-center text-sm text-text-body-mid italic dark:text-text-muted">
                No runs match &quot;{searchTerm}&quot;
              </div>
            ) : (
              (() => {
                let switchableIndex = 0;
                return pagedRuns.map((run) => {
                  const isCurrent = currentRunId === run.run_id;
                  const shortcutNumber = !isCurrent ? ++switchableIndex : null;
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

                  return (
                    <div
                      key={run.run_id}
                      onClick={() => {
                        if (!isCurrent) {
                          handleSelect(run.run_id);
                        } else {
                          onActiveRunSelected?.(run);
                        }
                      }}
                      className={`group flex items-center justify-between gap-4 p-3.5 transition-colors ${
                        isCurrent
                          ? 'border-l-4 border-l-accent-blue bg-accent-blue/5'
                          : 'cursor-pointer hover:bg-surface-100'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        {/* Row 1: Dedicated Run Title */}
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-text-ink dark:text-text-on-primary">
                            {run.run_name}
                          </span>
                          {run.run_id === latestRunId && (
                            <>
                              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-surface-200 px-1.5 py-0.5 text-[10px] leading-tight font-semibold text-text-muted dark:bg-surface-200">
                                Latest
                              </span>
                              <Kbd
                                size="sm"
                                variant="keycap"
                                showKeyboardIcon
                                className="hidden sm:inline-flex"
                                title="Press L to jump to latest run"
                              >
                                L
                              </Kbd>
                            </>
                          )}
                        </div>

                        {/* Row 2: Git Metadata (Plain text with icons, no badges) */}
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-text-body-mid dark:text-text-muted">
                          {run.git_branch ? (
                            <div
                              className="inline-flex max-w-xs items-center gap-1.5 truncate"
                              title={`Branch: ${run.git_branch}`}
                            >
                              <svg
                                className="size-3.5 shrink-0 text-accent-blue"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <line x1="6" y1="3" x2="6" y2="15" />
                                <circle cx="18" cy="6" r="3" />
                                <circle cx="6" cy="18" r="3" />
                                <path d="M18 9a9 9 0 0 1-9 9" />
                              </svg>
                              <span className="truncate font-medium text-text-ink dark:text-text-on-primary">
                                {run.git_branch}
                              </span>
                            </div>
                          ) : null}

                          {run.git_commit && (
                            <div
                              className="inline-flex items-center gap-1.5 font-mono"
                              title={`Commit SHA: ${run.git_commit_full || run.git_commit}`}
                            >
                              <svg
                                className="size-3.5 shrink-0 text-accent-blue"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <circle cx="12" cy="12" r="4" />
                                <line x1="12" y1="1.05" x2="12" y2="7" />
                                <line x1="12" y1="17.05" x2="12" y2="22.95" />
                              </svg>
                              <span className="font-semibold text-text-body-mid dark:text-text-on-primary">
                                {run.git_commit}
                              </span>
                            </div>
                          )}

                          {!run.git_branch && !run.git_commit && (
                            <span className="text-[11px] text-text-muted/70 italic select-none">
                              No git metadata
                            </span>
                          )}
                        </div>

                        {/* Row 3: Execution Telemetry (Timestamp, Duration, Test & Worker Counts) */}
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-body-mid dark:text-text-muted">
                          <span>{formatDate(run.started_at)}</span>
                          <span>·</span>
                          <span>{formatDuration(run.run_duration_ms)}</span>
                          <span>·</span>
                          <span>{run.run_total} tests</span>
                          {run.run_workers && run.run_workers > 1 && (
                            <>
                              <span>·</span>
                              <span>{run.run_workers} workers</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Pass Rate, Action Button & Muted Project Info */}
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <div className="flex items-center gap-3">
                          <div className="flex w-14 justify-end">
                            <PassRateBadge passRate={passRate} />
                          </div>

                          <button
                            type="button"
                            disabled={isCurrent}
                            className={`inline-flex w-20 items-center justify-center gap-1.5 rounded-md py-1 text-xs font-semibold transition-colors select-none ${
                              isCurrent
                                ? 'cursor-not-allowed border border-border-default bg-surface-100 text-text-ink opacity-40 dark:bg-surface-200 dark:text-text-on-primary'
                                : 'cursor-pointer border border-border-default bg-surface-100 text-accent-blue shadow-2xs hover:bg-surface-200'
                            }`}
                          >
                            {isCurrent ? 'Viewing' : 'Switch'}
                            {/*
                              Numbered shortcut embedded inside the button as a small flat Kbd
                              keycap (no height override, no keyboard icon prefix, 3D pressed-key
                              look disabled) so it reads as part of the button. It is rendered
                              only for switchable runs; on the Viewing run no keycap space is
                              reserved, so the "Viewing" label stays centered. The "L" shortcut
                              still uses the small Kbd keycap next to the "Latest" badge.
                            */}
                            {shortcutNumber !== null && (
                              <Kbd
                                size="sm"
                                variant="keycap"
                                flat
                                title={`Press ${shortcutNumber} to switch to this run`}
                              >
                                {shortcutNumber}
                              </Kbd>
                            )}
                          </button>
                        </div>

                        {run.projectId && (
                          <div
                            className="flex items-center gap-1.5 text-[11px] text-text-muted"
                            title={
                              projectMap.get(run.projectId)
                                ? `${projectMap.get(run.projectId)?.projectName} (${run.projectId})`
                                : run.projectId
                            }
                          >
                            <span className="max-w-35 truncate font-mono">{run.projectId}</span>
                            {projectMap.get(run.projectId) && (
                              <>
                                <span>·</span>
                                <span>{projectMap.get(run.projectId)?.runCount} runs</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                });
              })()
            )}
          </div>
        </div>

        {/* Pagination Footer */}
        {filteredRuns.length > pagination.pageSize && (
          <div className="pt-1">
            <PaginationFooter
              label="runs"
              total={filteredRuns.length}
              start={pagination.start}
              pageLength={pagedRuns.length}
              currentPage={pagination.currentPage}
              totalPages={pagination.totalPages}
              onPageChange={pagination.setPage}
            />
          </div>
        )}
      </div>
    </BaseModal>
  );
}
