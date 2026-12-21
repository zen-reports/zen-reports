import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HistoryData, RemoteProjectSummary, ReportData } from '@zen-reports/zen-core/browser';
import {
  formatRunFetchError,
  pickLatestRun,
  readUrlFilters,
  SWITCH_OVERLAY_DELAY_MS,
} from '@/utils/appHelpers';

/** User-facing feedback (toast) emitted while data loads or filters change. */
export interface DashboardFeedback {
  type: 'success' | 'error' | 'info';
  title: string;
  message: string;
  duration?: number;
}

/** Dependencies the dashboard data hook needs from its host component. */
export interface UseDashboardDataOptions {
  /** Shows a toast for load/switch feedback. */
  notify: (feedback: DashboardFeedback) => void;
  /** Applies theme and dark-mode preferences carried by a freshly loaded report. */
  onReportLoaded: (data: ReportData) => void;
}

/** Everything the dashboard layout needs from the orchestrated data layer. */
export interface UseDashboardDataResult {
  reportData: ReportData | null;
  isLoading: boolean;
  loadError: { runId: string; message: string } | null;
  historyData: HistoryData | null;
  historyError: string | null;
  dismissHistoryError: () => void;
  projects: RemoteProjectSummary[];
  selectedProjectId: string;
  effectiveRunId: string | null;
  isProjectSwitching: boolean;
  showBusyOverlay: boolean;
  handleSelectRun: (runId: string) => void;
  loadLatestRun: (shouldPushState?: boolean) => Promise<void>;
  handleSelectProject: (projectId: string) => void;
}

/**
 * Orchestrates the dashboard's data layer: report loading, history fetching, project
 * discovery and filtering, and run switching. Owns the loading/error/switching state,
 * keeps the URL's `projectId`/`runId` axes in step with the filters, and reports
 * progress and failures to the host through `notify` and `onReportLoaded`.
 *
 * @param options - Host-supplied feedback callbacks (`notify` for toasts, `onReportLoaded`
 *   for applying a loaded report's theme preferences).
 * @returns The orchestrated data state, derived run id, and filter/run switch handlers.
 */
export function useDashboardData(options: UseDashboardDataOptions): UseDashboardDataResult {
  const { notify, onReportLoaded } = options;
  const notifyRef = useRef(notify);
  const onReportLoadedRef = useRef(onReportLoaded);
  useEffect(() => {
    notifyRef.current = notify;
    onReportLoadedRef.current = onReportLoaded;
  }, [notify, onReportLoaded]);

  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [historyData, setHistoryData] = useState<HistoryData | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [projects, setProjects] = useState<RemoteProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    () => readUrlFilters().projectId
  );
  const [selectedRunId, setSelectedRunId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('runId');
  });
  // True while a project-scoped load is pending; drives the dimmed content and the overlay.
  const [isProjectSwitching, setIsProjectSwitching] = useState(false);
  // True once a pending load has outlasted the anti-flicker delay; drives the busy overlay.
  const [showBusyOverlay, setShowBusyOverlay] = useState(false);
  const [loadError, setLoadError] = useState<{ runId: string; message: string } | null>(null);

  // Invalidates in-flight project loads: only the most recent request may write to state.
  const projectLoadGenerationRef = useRef(0);
  // Aborts the previous project load when a newer selection supersedes it.
  const projectLoadAbortRef = useRef<AbortController | null>(null);
  // Last project whose scoped load succeeded; a failed switch reverts to it so the URL and the
  // displayed data never disagree.
  const lastGoodProjectIdRef = useRef(selectedProjectId);
  // Holds the project a failed switch is reverting to, so the project-change effect can skip the
  // redundant reload of that project (its data is already on screen) without a consume-once flag.
  const revertTargetProjectRef = useRef<string | null>(null);

  /**
   * Loads a specific historical run into the dashboard, updating the URL's `runId` axis and
   * announcing success or failure through a toast. Silently no-ops on file:// reports.
   *
   * @param runId - Unique identifier of the run to load.
   * @param shouldPushState - When true, records the selection in browser history.
   * @returns {Promise<void>} Resolves when the load settles (success or failure).
   */
  const loadRunById = useCallback(
    async (runId: string, shouldPushState = true) => {
      if (typeof window === 'undefined' || window.location.protocol === 'file:') return;
      try {
        setIsLoading(true);
        const resp = await fetch(`./api/runs/${encodeURIComponent(runId)}`);
        if (resp.ok) {
          const data = (await resp.json()) as ReportData;
          setReportData(data);
          setSelectedRunId(runId);
          setLoadError(null);
          onReportLoadedRef.current(data);

          if (shouldPushState) {
            const url = new URL(window.location.href);
            url.searchParams.set('runId', runId);
            window.history.pushState({ runId }, '', url.toString());
          }

          const targetRunName =
            data.testRun?.testRunName ||
            historyData?.runs?.find((r) => r.run_id === runId)?.run_name ||
            'Selected Run';
          notifyRef.current({
            type: 'success',
            title: 'Execution Run Switched',
            message: `Now viewing ${targetRunName}. All report data and dashboards are updated.`,
            duration: 5000,
          });
        } else {
          const errorMsg = await formatRunFetchError(resp, runId);
          setLoadError({ runId, message: errorMsg });
          setSelectedRunId(runId);
          if (shouldPushState) {
            const url = new URL(window.location.href);
            url.searchParams.set('runId', runId);
            window.history.pushState({ runId }, '', url.toString());
          }
          notifyRef.current({
            type: 'error',
            title: 'Failed to Switch Run',
            message: errorMsg,
          });
        }
      } catch (e) {
        console.warn(`Failed to fetch run ${runId}:`, e);
        const errorMsg = e instanceof Error ? e.message : 'Network error loading report data';
        setLoadError({ runId, message: errorMsg });
        setSelectedRunId(runId);
        notifyRef.current({
          type: 'error',
          title: 'Failed to Switch Run',
          message: errorMsg,
        });
      } finally {
        setIsLoading(false);
      }
    },
    [historyData]
  );

  /**
   * Applies the latest run's report data to the dashboard, resets the selected run state
   * to null (canonical latest-run state), and shows the success toast confirming the switch.
   *
   * @param data - Parsed report data payload of the latest execution run.
   * @returns {void} No return value; updates dashboard state, loading state, and toast notification.
   */
  const applyLatestReport = useCallback((data: ReportData) => {
    setReportData(data);
    onReportLoadedRef.current(data);
    setSelectedRunId(null);
    setIsLoading(false);
    notifyRef.current({
      type: 'success',
      title: 'Switched to Latest Execution Run',
      message: `Now viewing the latest run: ${data.testRun?.testRunName || 'Latest Run'}. All report data and dashboards are updated.`,
      duration: 5000,
    });
  }, []);

  /**
   * Loads the latest run from inline report data or `./report.json`, optionally recording the
   * "latest run" state in browser history by dropping the `runId` query parameter.
   *
   * @param shouldPushState - When true, removes `runId` from the URL so the canonical
   *   latest-run state is represented by its absence.
   * @returns {Promise<void>} Resolves when the latest report has been applied or loading ends.
   */
  const loadLatestRun = useCallback(
    async (shouldPushState = true) => {
      setIsLoading(true);
      setLoadError(null);

      if (shouldPushState && typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        // Drops only the run axis; ?projectId= survives so the project filter stays intact
        // when the user switches back to the latest run.
        url.searchParams.delete('runId');
        window.history.pushState({}, '', url.pathname + (url.search ? url.search : ''));
      }

      // Check inline report data
      const inlineEl = document.getElementById('report-data');
      if (inlineEl) {
        const text = inlineEl.textContent?.trim();
        if (text) {
          try {
            const data = JSON.parse(text) as ReportData;
            applyLatestReport(data);
            return;
          } catch {
            /* fall through */
          }
        }
      }

      // Fetch latest report.json
      if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
        try {
          const resp = await fetch('./report.json');
          if (resp.ok) {
            const data = (await resp.json()) as ReportData;
            applyLatestReport(data);
            return;
          }
        } catch {
          /* ignore error */
        } finally {
          setIsLoading(false);
        }
      }
      setIsLoading(false);
    },
    [applyLatestReport]
  );

  /**
   * Routes run selection to the appropriate loader. Selecting the latest run goes through
   * loadLatestRun so the canonical latest-run state (no `runId` in the URL, selectedRunId
   * reset to null, latest-run toast) is consistent across all switcher paths (L shortcut,
   * number shortcuts, and row clicks); every other run goes through loadRunById.
   *
   * @param runId - Unique identifier of the run the user requested to switch to.
   * @returns {void} No return value; triggers loadLatestRun for the latest run or loadRunById otherwise.
   */
  const handleSelectRun = useCallback(
    (runId: string) => {
      const latestRunId =
        historyData && historyData.runs.length > 0
          ? historyData.runs[historyData.runs.length - 1].run_id
          : null;
      if (latestRunId !== null && runId === latestRunId) {
        void loadLatestRun(true);
      } else {
        void loadRunById(runId, true);
      }
    },
    [historyData, loadRunById, loadLatestRun]
  );

  /**
   * Writes the project filter into the URL query string, clearing the run axis in the same
   * navigation entry. A project change always returns the dashboard to that project's latest
   * run, which the address bar represents by the absence of `runId`.
   *
   * @param projectId - Project id to record, or an empty string to clear the parameter.
   * @param replace - When true, replaces the current history entry instead of pushing a new one.
   * @returns {void}
   */
  const syncProjectParam = useCallback((projectId: string, replace = false) => {
    if (typeof window === 'undefined' || window.location.protocol === 'file:') return;
    const url = new URL(window.location.href);
    if (projectId) url.searchParams.set('projectId', projectId);
    else url.searchParams.delete('projectId');
    url.searchParams.delete('runId');
    const target = url.pathname + url.search;
    if (replace) window.history.replaceState({}, '', target);
    else window.history.pushState({}, '', target);
  }, []);

  /**
   * Reports a failed project switch: shows an error toast and, when the failed project is not
   * the last known good one, reverts the filter so the URL and the displayed data never disagree.
   *
   * @param projectId - Project id whose scoped load failed.
   * @param message - Human-readable failure reason shown in the toast.
   * @param generation - Load generation; feedback only fires while this load is still the latest.
   * @returns {void}
   */
  const failProjectSwitch = useCallback(
    (projectId: string, message: string, generation: number) => {
      if (generation !== projectLoadGenerationRef.current) return;
      notifyRef.current({
        type: 'error',
        title: 'Failed to Switch Project',
        message,
      });
      if (lastGoodProjectIdRef.current !== projectId) {
        // Record the revert target so the project-change effect skips the redundant reload of
        // the project we are returning to, whose data is already on screen.
        revertTargetProjectRef.current = lastGoodProjectIdRef.current;
        setSelectedProjectId(lastGoodProjectIdRef.current);
        syncProjectParam(lastGoodProjectIdRef.current, true);
      }
    },
    [syncProjectParam]
  );

  /**
   * Loads the history and report scoped to a project, so the dashboard always shows a run that
   * belongs to the active filter. Each request is tagged with a generation counter so a slow
   * response can never overwrite the results of a later one, and the previous in-flight load is
   * aborted when a newer selection supersedes it. While a load is pending the dashboard dims its
   * content and, after a short anti-flicker delay, shows a switching overlay.
   *
   * @param projectId - Project id to filter by, or an empty string for all projects.
   * @param options.includeReport - When false, loads history only and leaves the report untouched.
   * @param options.notifyFailure - When true, a failed switch shows an error toast and reverts
   *   the project filter; used for user-initiated switches, not the silent mount-time deep link.
   * @returns True when the scoped history loaded, false when the request failed.
   */
  const loadProjectScope = useCallback(
    async (projectId: string, options?: { includeReport?: boolean; notifyFailure?: boolean }) => {
      if (typeof window === 'undefined' || window.location.protocol === 'file:') return false;
      const generation = ++projectLoadGenerationRef.current;
      projectLoadAbortRef.current?.abort();
      const controller = new AbortController();
      projectLoadAbortRef.current = controller;

      setIsProjectSwitching(true);

      try {
        const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
        const resp = await fetch(`./api/runs${query}`, { signal: controller.signal });
        if (!resp.ok) {
          if (options?.notifyFailure) {
            failProjectSwitch(
              projectId,
              `The history server responded with status ${resp.status}.`,
              generation
            );
          }
          return false;
        }
        const scoped = (await resp.json()) as HistoryData;
        if (generation !== projectLoadGenerationRef.current) return false;
        setHistoryData(scoped);
        lastGoodProjectIdRef.current = projectId;

        if (options?.includeReport === false) return true;

        const latest = pickLatestRun(scoped.runs);
        if (!latest) return true;

        const reportResp = await fetch(`./api/runs/${encodeURIComponent(latest.run_id)}`, {
          signal: controller.signal,
        });
        if (!reportResp.ok) return true;
        const report = (await reportResp.json()) as ReportData;
        if (generation !== projectLoadGenerationRef.current) return true;
        setReportData(report);
        onReportLoadedRef.current(report);
        setLoadError(null);
        return true;
      } catch (err) {
        // Superseded by a newer selection: the newer load owns the overlay and the data.
        if ((err as Error | undefined)?.name === 'AbortError') return false;
        if (options?.notifyFailure) {
          failProjectSwitch(
            projectId,
            err instanceof Error ? err.message : 'Could not reach the history server.',
            generation
          );
        }
        // keep the previously loaded data when the scoped reload fails
        return false;
      } finally {
        // A superseded load must not clear the overlay the newer load owns.
        if (generation === projectLoadGenerationRef.current) {
          setIsProjectSwitching(false);
        }
      }
    },
    [failProjectSwitch]
  );

  // Anti-flicker: surface the overlay only if a load is still pending after a beat.
  useEffect(() => {
    if (!isLoading && !isProjectSwitching) return;
    const timer = setTimeout(() => setShowBusyOverlay(true), SWITCH_OVERLAY_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setShowBusyOverlay(false);
    };
  }, [isLoading, isProjectSwitching]);

  // Tracks the current project id for the popstate listener without re-subscribing on change.
  const selectedProjectIdRef = useRef(selectedProjectId);
  useEffect(() => {
    selectedProjectIdRef.current = selectedProjectId;
  }, [selectedProjectId]);

  // Restores the project and run filters from the URL on back/forward navigation.
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const nextProjectId = params.get('projectId') ?? '';
      // Restore the project axis too, so back/forward keeps the filter in step with the URL.
      setSelectedProjectId(nextProjectId);
      const targetRunId = params.get('runId');
      if (targetRunId) {
        void loadRunById(targetRunId, false);
      } else if (nextProjectId === selectedProjectIdRef.current) {
        // Same project: the filter-change effect will not refire, so load the latest run here.
        void loadLatestRun(false);
      }
      // A different project with no explicit run is owned by the filter-change effect, which loads
      // that project's latest run behind the switch overlay; loading it here too would double-fetch
      // and flash the full-page loader.
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [loadRunById, loadLatestRun]);

  // Initial load on mount: report data (deep-linked run, inline snapshot, or ./report.json)
  // and history (scoped deep link, inline snapshot, or ./history.json).
  useEffect(() => {
    void (async () => {
      /**
       * Loads the initial report: a deep-linked run when `?runId=` is present, otherwise the
       * inline snapshot or `./report.json` (skipped when a scoped project deep link owns the
       * report).
       *
       * @returns {Promise<void>} Resolves once the report source has been applied or skipped.
       */
      async function loadReportData() {
        if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
          const params = new URLSearchParams(window.location.search);
          const targetRunId = params.get('runId');
          if (targetRunId) {
            try {
              const resp = await fetch(`./api/runs/${encodeURIComponent(targetRunId)}`);
              if (resp.ok) {
                const data = (await resp.json()) as ReportData;
                setReportData(data);
                onReportLoadedRef.current(data);
                setSelectedRunId(targetRunId);
                setLoadError(null);
                return;
              }
              const errorMsg = await formatRunFetchError(resp, targetRunId);
              setLoadError({ runId: targetRunId, message: errorMsg });
              setSelectedRunId(targetRunId);
              return;
            } catch (e) {
              const errorMsg = e instanceof Error ? e.message : 'Network error loading report data';
              setLoadError({ runId: targetRunId, message: errorMsg });
              setSelectedRunId(targetRunId);
              return;
            }
          }
        }

        // A scoped deep link supplies its own report: ./report.json is the latest run overall and
        // may belong to a different project than the active filter.
        if (readUrlFilters().projectId) return;

        // First check for embedded inline report data (used in static single-file HTML reports)
        const inlineEl = document.getElementById('report-data');

        if (inlineEl) {
          const text = inlineEl.textContent?.trim();

          if (text) {
            try {
              const data = JSON.parse(text);
              setReportData(data);
              onReportLoadedRef.current(data);

              return;
            } catch {
              // ignore parse errors and proceed
            }
          }
        }

        // Only attempt fetching if not running under file:// protocol (e.g., local dev server)
        if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
          const resp = await fetch('./report.json');

          if (resp.ok) {
            const data = await resp.json();
            setReportData(data);
            onReportLoadedRef.current(data);
            return;
          }
        }
      }

      /**
       * Loads the initial history: inline snapshot, then the project-scoped API for a deep-linked
       * project, then the unscoped `./history.json` dataset as the fallback.
       *
       * @returns {Promise<void>} Resolves once the history source has been applied or skipped.
       */
      const loadHistory = async () => {
        const inlineEl = document.getElementById('history-data');

        if (inlineEl) {
          const text = inlineEl.textContent?.trim();

          if (text) {
            try {
              setHistoryData(JSON.parse(text) as HistoryData);
            } catch {
              /* fall through to fetch */
            }
          }
        }

        // Deep-linked project filter: load history and report as a pair from the scoped endpoint,
        // since both ./report.json and history.json are unscoped and may belong to another project.
        const { projectId: deepLinkedProjectId, runId: deepLinkedRunId } = readUrlFilters();
        if (deepLinkedProjectId) {
          const loaded = await loadProjectScope(deepLinkedProjectId, {
            includeReport: !deepLinkedRunId,
          });
          if (loaded) return;
          /* fall through to the unscoped snapshot when the scoped query fails */
        }

        // If running over HTTP (server mode), fetch the full history dataset (up to 50 runs or DB query)
        // so the user gets complete historical depth seamlessly
        if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
          try {
            const resp = await fetch('./history.json', { cache: 'no-store' });
            if (resp.ok) {
              const fullHistory = (await resp.json()) as HistoryData;
              setHistoryData(fullHistory);
              setHistoryError(null);
              return;
            }
            if (resp.status === 403 || resp.status === 401) {
              let detail = 'API key is not authorized for the requested projectId.';
              try {
                const errBody = (await resp.json()) as { error?: string; message?: string };
                if (errBody.error || errBody.message) {
                  detail = errBody.error ?? errBody.message ?? detail;
                }
              } catch {
                /* ignore non-JSON error body */
              }
              setHistoryData(null);
              setProjects([]);
              setHistoryError(detail);
              return;
            }
          } catch {
            /* keep inline history if fetch fails */
          }
        }
      };

      try {
        await Promise.all([loadReportData(), loadHistory()]);
      } catch (err) {
        console.warn('Could not load report data:', err);
      } finally {
        setIsLoading(false);
      }
    })();
  }, [loadProjectScope]);

  // Discovers projects for the run switcher's project filter. Server-mode only: the offline
  // single-file report has no API to enumerate projects, so the filter row stays hidden.
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.protocol === 'file:') return;
    let cancelled = false;
    void (async () => {
      try {
        const resp = await fetch('./api/projects');
        if (!resp.ok || cancelled) return;
        const payload = (await resp.json()) as { data?: RemoteProjectSummary[] };
        if (cancelled || !Array.isArray(payload.data)) return;
        setProjects(payload.data);
        // A deep link can outlive its project (renamed, or no longer has runs). Left unchecked,
        // the filter stays active while its chip is absent from the list, leaving no way to reset
        // it, so drop the stale parameter instead.
        const deepLinkedProjectId = new URLSearchParams(window.location.search).get('projectId');
        const hasValidDeepLink =
          deepLinkedProjectId &&
          payload.data.some((project) => project.projectId === deepLinkedProjectId);

        if (!hasValidDeepLink && payload.data.length > 0) {
          const defaultProjectId = payload.data[0].projectId;
          setSelectedProjectId(defaultProjectId);
          syncProjectParam(defaultProjectId, true);
        } else if (deepLinkedProjectId && !hasValidDeepLink) {
          setSelectedProjectId('');
          syncProjectParam('', true);
        }
      } catch {
        // ignore — project discovery is optional
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [syncProjectParam]);

  /**
   * Updates the active project filter, records it in the URL, and lets the filter-change
   * effect load that project's latest run.
   *
   * @param projectId - Project id to filter by, or an empty string for all projects.
   * @returns {void}
   */
  const handleSelectProject = useCallback(
    (projectId: string) => {
      if (projectId === selectedProjectId) return;
      setSelectedProjectId(projectId);
      syncProjectParam(projectId);
    },
    [selectedProjectId, syncProjectParam]
  );

  // Reloads the scoped history and that project's latest run whenever the project filter
  // changes — user selection, a deep link, or back/forward navigation. Clearing the selected run
  // is what puts the dashboard back on the latest run, since the latest run carries no `runId`.
  // The first render is skipped so the mount effect keeps serving the inline/history.json dataset.
  // Track the previous projectId instead of a boolean ref so React StrictMode's
  // mount -> unmount -> remount cycle does not fire a spurious reload on initial mount.
  const prevSelectedProjectIdRef = useRef(selectedProjectId);
  useEffect(() => {
    if (prevSelectedProjectIdRef.current === selectedProjectId) {
      return;
    }
    prevSelectedProjectIdRef.current = selectedProjectId;
    // A failed switch reverts the filter to the last known good project; its data is already on
    // screen, so skip the redundant reload. The target is cleared on every run, so a stale value
    // can never swallow a later legitimate load.
    const revertTarget = revertTargetProjectRef.current;
    revertTargetProjectRef.current = null;
    if (revertTarget !== null && revertTarget === selectedProjectId) {
      return;
    }
    setSelectedRunId(null);
    void loadProjectScope(selectedProjectId, { notifyFailure: true });
  }, [selectedProjectId, loadProjectScope]);

  const effectiveRunId = useMemo(() => {
    if (selectedRunId) {
      return selectedRunId;
    }
    const runs = historyData?.runs;
    if (!runs || runs.length === 0) {
      return null;
    }
    // Viewing the latest run: the loaded data is the report.json snapshot. Match it
    // against the history by start time so the "Viewing" badge reflects the data
    // actually displayed — even when that run is missing from history (e.g., its
    // history write failed).
    const startedAt = reportData?.testRun?.summary?.startTime;
    if (startedAt) {
      const matched = runs.find((run) => run.started_at === startedAt);
      return matched ? matched.run_id : null;
    }
    return runs[runs.length - 1].run_id;
  }, [selectedRunId, historyData, reportData]);

  /**
   * Clears the remote-history error banner.
   *
   * @returns {void}
   */
  const dismissHistoryError = useCallback(() => {
    setHistoryError(null);
  }, []);

  return {
    reportData,
    isLoading,
    loadError,
    historyData,
    historyError,
    dismissHistoryError,
    projects,
    selectedProjectId,
    effectiveRunId,
    isProjectSwitching,
    showBusyOverlay,
    handleSelectRun,
    loadLatestRun,
    handleSelectProject,
  };
}
