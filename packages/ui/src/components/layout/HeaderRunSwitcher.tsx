import { useState, useRef, useEffect, useMemo } from 'react';
import CurrentRunMissingNotice from '@/components/shared/CurrentRunMissingNotice';
import type { HistoryRun } from '@zen-reports/zen-core/browser';
import { formatDate, formatDuration, computePassRate } from '@zen-reports/zen-core/browser';
import { PassRateBadge } from '@/components/shared/PassRateBadge';
import Kbd from '@/components/shared/Kbd';

export interface HeaderRunSwitcherProps {
  currentRunId: string | null;
  runs: HistoryRun[];
  onSelectRun: (runId: string) => void;
  onOpenFullModal: () => void;
  onActiveRunSelected?: (run: HistoryRun) => void;
}

/**
 * HeaderRunSwitcher renders a quick dropdown menu in the top navigation bar to switch between
 * recent test runs, jump directly to the latest execution run, or launch the full Run Switcher modal.
 *
 * @param props - Component properties for the run switcher dropdown.
 * @param props.currentRunId - Unique identifier of the currently active test run.
 * @param props.runs - List of historical execution runs.
 * @param props.onSelectRun - Callback triggered when the user switches to a different run.
 * @param props.onOpenFullModal - Callback triggered when the user requests the full run switcher modal.
 * @param props.onActiveRunSelected - Optional callback triggered when the user selects the currently active run.
 * @returns The rendered dropdown switcher component, or null if there is only 1 run.
 */
export function HeaderRunSwitcher({
  currentRunId,
  runs,
  onSelectRun,
  onOpenFullModal,
  onActiveRunSelected,
}: HeaderRunSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const hasMultipleRuns = runs.length > 1;

  // Runs in reverse chronological order (newest first)
  const sortedRuns = useMemo(() => [...runs].reverse(), [runs]);
  const latestRun = sortedRuns[0] ?? null;
  const isViewingLatest = Boolean(latestRun && currentRunId === latestRun.run_id);
  const isCurrentRunMissing = useMemo(
    () => runs.length > 0 && (!currentRunId || !runs.some((r) => r.run_id === currentRunId)),
    [runs, currentRunId]
  );

  // Open the dropdown when the Q shortcut dispatches the event
  useEffect(() => {
    /**
     * Opens the quick switcher dropdown.
     *
     * @returns {void} No return value; sets the dropdown open state to true.
     */
    const onOpen = () => setIsOpen(true);
    window.addEventListener('zen:open-quick-switcher', onOpen);
    return () => window.removeEventListener('zen:open-quick-switcher', onOpen);
  }, []);

  // Close the dropdown when the full Run Switcher modal opens so its keydown handler
  // does not shadow the modal's handler (document listeners fire before window listeners)
  useEffect(() => {
    /**
     * Closes the quick switcher dropdown when the full run switcher modal is opened.
     *
     * @returns {void} No return value; sets the dropdown open state to false.
     */
    const onClose = () => setIsOpen(false);
    window.addEventListener('zen:close-quick-switcher', onClose);
    return () => window.removeEventListener('zen:close-quick-switcher', onClose);
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // Render active run at the top of the menu, followed by the latest remaining runs (up to 5 total)
  const recentRuns = useMemo(() => {
    if (!currentRunId) return sortedRuns.slice(0, 5);

    const activeIdx = sortedRuns.findIndex((r) => r.run_id === currentRunId);
    if (activeIdx === -1) {
      return sortedRuns.slice(0, 5);
    }

    const activeRun = sortedRuns[activeIdx];
    const otherRuns = sortedRuns.filter((r) => r.run_id !== currentRunId);
    return [activeRun, ...otherRuns].slice(0, 5);
  }, [sortedRuns, currentRunId]);

  // Key navigation while dropdown is open
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      // Do not intercept if typing inside an input/textarea
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
      } else if (event.key.toLowerCase() === 'l') {
        if (latestRun) {
          event.preventDefault();
          event.stopPropagation();
          if (isViewingLatest) {
            onActiveRunSelected?.(latestRun);
          } else {
            onSelectRun(latestRun.run_id);
            setIsOpen(false);
          }
        }
      } else if (['1', '2', '3', '4', '5'].includes(event.key)) {
        const pressedNum = parseInt(event.key, 10);
        // Shortcuts 1-4 correspond to switchable (non-active) runs only
        const switchableRuns = recentRuns.filter((r) => r.run_id !== currentRunId);
        const targetRun = switchableRuns[pressedNum - 1];
        if (targetRun) {
          event.preventDefault();
          event.stopPropagation();
          onSelectRun(targetRun.run_id);
          setIsOpen(false);
        } else if (pressedNum === 1 && recentRuns.some((r) => r.run_id === currentRunId)) {
          // If 1 was pressed thinking it was row 1 (the active run), inform user without closing menu
          const activeRun = runs.find((r) => r.run_id === currentRunId);
          if (activeRun) {
            event.preventDefault();
            event.stopPropagation();
            onActiveRunSelected?.(activeRun);
          }
        }
      } else if (['6', '7', '8', '9', '0'].includes(event.key)) {
        // Prevent numeric keys from propagating outside the quick switcher menu
        event.preventDefault();
        event.stopPropagation();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    latestRun,
    isViewingLatest,
    onSelectRun,
    onActiveRunSelected,
    recentRuns,
    currentRunId,
    runs,
  ]);

  // If there are no multiple runs to switch between, do not render a switcher button
  if (!hasMultipleRuns) {
    return null;
  }

  return (
    <div ref={containerRef} className="relative inline-flex shrink-0 items-center">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="true"
        aria-expanded={isOpen}
        title="Switch test run (Press Q or click for quick menu, / for full search)"
        className={`group inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs leading-none font-semibold shadow-2xs transition-all select-none focus-visible:ring-2 focus-visible:ring-accent-blue focus-visible:outline-none ${
          isOpen
            ? 'border-accent-blue bg-accent-blue/15 text-accent-blue'
            : 'border-accent-blue/35 bg-accent-blue/10 text-accent-blue hover:border-accent-blue/60 hover:bg-accent-blue/20'
        }`}
      >
        <svg
          className="size-3.5 shrink-0 text-accent-blue"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <span>Switch Run</span>
        <svg
          className={`size-3 shrink-0 text-accent-blue transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.25}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="Test run quick switcher"
          className="absolute top-full left-0 z-50 mt-1.5 w-80 animate-in divide-y divide-border-default/60 rounded-lg border border-border-default bg-surface-50 py-1.5 text-xs shadow-xl duration-100 fade-in zoom-in-95 sm:w-md dark:bg-surface-100"
        >
          {/* Recent Runs list */}
          <div className="p-1.5">
            {isCurrentRunMissing && <CurrentRunMissingNotice className="mx-1 mb-1.5 text-[11px]" />}
            <div className="px-2.5 py-1 text-[11px] font-semibold tracking-wider text-text-muted uppercase">
              Recent Executions
            </div>
            <div className="mt-0.5 space-y-1">
              {(() => {
                let switchableIndex = 0;
                return recentRuns.map((run) => {
                  const isCurrent = run.run_id === currentRunId;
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
                      role="menuitem"
                      onClick={() => {
                        if (!isCurrent) {
                          onSelectRun(run.run_id);
                          setIsOpen(false);
                        } else {
                          onActiveRunSelected?.(run);
                        }
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left transition-colors ${
                        isCurrent
                          ? 'cursor-default border-l-4 border-l-accent-blue bg-accent-blue/5 select-none'
                          : 'cursor-pointer text-text-ink hover:bg-surface-200/80 dark:text-text-on-primary dark:hover:bg-surface-200'
                      }`}
                    >
                      {/* Left: 3-row layout */}
                      <div className="min-w-0 flex-1">
                        {/* Row 1: Run Name + Latest tag + Viewing tag */}
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-xs font-semibold ${
                              isCurrent
                                ? 'text-accent-blue'
                                : 'text-text-ink dark:text-text-on-primary'
                            }`}
                          >
                            {run.run_name}
                          </span>
                          {run.run_id === latestRun?.run_id && (
                            <span className="shrink-0 rounded border border-border-default/80 bg-surface-200 px-1.5 py-0.5 text-[9px] leading-tight font-semibold text-text-body-mid dark:bg-surface-200 dark:text-text-on-primary">
                              Latest
                            </span>
                          )}
                          {isCurrent && (
                            <span className="shrink-0 rounded border border-accent-blue/30 bg-accent-blue/15 px-1.5 py-0.5 text-[9px] leading-tight font-semibold text-accent-blue dark:bg-accent-blue/25 dark:text-accent-blue">
                              Viewing
                            </span>
                          )}
                        </div>

                        {/* Row 2: Git Metadata (Branch & Commit) */}
                        <div className="mt-1 flex items-center gap-2.5 text-[11px]">
                          {run.git_branch ? (
                            <div
                              className="inline-flex max-w-60 items-center gap-1 truncate font-medium text-text-ink dark:text-text-on-primary"
                              title={`Branch: ${run.git_branch}`}
                            >
                              <svg
                                className="size-3 shrink-0 text-accent-blue"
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
                              <span className="truncate">{run.git_branch}</span>
                            </div>
                          ) : null}

                          {run.git_commit && (
                            <div
                              className="inline-flex items-center gap-1 font-mono text-[10.5px] text-text-body-mid dark:text-text-muted"
                              title={`Commit SHA: ${run.git_commit_full || run.git_commit}`}
                            >
                              <svg
                                className="size-2.5 shrink-0 text-accent-blue"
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
                              <span>{run.git_commit}</span>
                            </div>
                          )}

                          {!run.git_branch && !run.git_commit && (
                            <span className="text-[10.5px] text-text-muted/60 italic">
                              No git metadata
                            </span>
                          )}
                        </div>

                        {/* Row 3: Telemetry (Timestamp, Duration, Test Count) */}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-text-muted">
                          {run.started_at && <span>{formatDate(run.started_at)}</span>}
                          {run.run_duration_ms > 0 && (
                            <>
                              <span>·</span>
                              <span>{formatDuration(run.run_duration_ms)}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{run.run_total} tests</span>
                        </div>
                      </div>

                      {/* Right: Pass Rate Badge + Shortcut Keycap */}
                      <div className="flex shrink-0 items-center gap-2">
                        <PassRateBadge passRate={passRate} />
                        {shortcutNumber !== null ? (
                          <Kbd
                            size="sm"
                            variant="keycap"
                            showKeyboardIcon
                            className="hidden sm:inline-flex"
                            title={`Press ${shortcutNumber} to switch to this run`}
                          >
                            {shortcutNumber}
                          </Kbd>
                        ) : (
                          <div className="hidden w-7.5 sm:block" aria-hidden="true" />
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Quick jump to Latest Run if NOT already viewing it */}
          {latestRun && !isViewingLatest && (
            <div className="p-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSelectRun(latestRun.run_id);
                  setIsOpen(false);
                }}
                className="group flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-left text-text-ink transition-colors hover:bg-surface-200/80 dark:text-text-on-primary dark:hover:bg-surface-200"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <svg
                    className="size-3.5 shrink-0 text-accent-blue"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                    />
                  </svg>
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-text-ink dark:text-text-on-primary">
                      Jump to Latest Run
                    </span>
                    <span className="ml-1.5 truncate text-[11px] text-text-muted">
                      ({latestRun.run_name})
                    </span>
                  </div>
                </div>
                <Kbd
                  size="sm"
                  variant="keycap"
                  showKeyboardIcon
                  className="hidden sm:inline-flex"
                  title="Press L to jump to latest run"
                >
                  L
                </Kbd>
              </button>
            </div>
          )}

          {/* Footer action: Open full switcher modal */}
          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsOpen(false);
                onOpenFullModal();
              }}
              className="group flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 font-medium text-text-ink transition-colors hover:bg-surface-200/80 dark:text-text-on-primary dark:hover:bg-surface-200"
            >
              <div className="flex items-center gap-2">
                <svg
                  className="size-3.5 text-text-muted transition-colors group-hover:text-text-ink dark:group-hover:text-text-on-primary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <span>Browse all {runs.length} runs & search...</span>
              </div>
              <Kbd
                size="sm"
                variant="keycap"
                showKeyboardIcon
                className="hidden sm:inline-flex"
                title="Press / to open full run search modal"
              >
                /
              </Kbd>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
export default HeaderRunSwitcher;
