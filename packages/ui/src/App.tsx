import faviconRaw from '@/assets/favicon.svg?raw';
import Overview from '@/components/dashboard/Overview';
import FailuresSection from '@/components/failures/FailuresSection';
import FilesSection from '@/components/files/FilesSection';
import HistorySection from '@/components/history/HistorySection';
import Sidebar, { type TabKey } from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import {
  ConfigGeneratorModal,
  type ConfigGeneratorModalProps,
} from '@/components/layout/ConfigGeneratorModal';
import NotificationCenterModal from '@/components/layout/NotificationCenterModal';
import { ShortcutsModal } from '@/components/shared/ShortcutsModal';
import BackToTopButton from '@/components/shared/BackToTopButton';
import RunSwitcherModal from '@/components/shared/RunSwitcherModal';
import { SwitchOverlay } from '@/components/shared/SwitchOverlay';
import Toast, { type ToastNotification } from '@/components/shared/Toast';
import SuitesSection from '@/components/suites/SuitesSection';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useNotifications } from '@/hooks/useNotifications';
import { copyToClipboard } from '@/utils/clipboard';
import {
  buildProjectColorMap,
  collectAllCases,
  DEFAULT_TEST_ENVIRONMENT,
  normalizeTheme,
  parseDarkMode,
  toThemeMode,
} from '@zen-reports/zen-core/browser';
import type {
  HistoryConfig,
  HistoryData,
  HistoryRun,
  RemoteProjectSummary,
  ThemeMode,
} from '@zen-reports/zen-core/browser';
import type { ReportData, TestSuite } from '@zen-reports/zen-core/browser';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

const ProjectsSection = lazy(() => import('@/components/projects/ProjectsSection'));
const TrendsSection = lazy(() => import('@/components/trends/TrendsSection'));
const InsightsSection = lazy(() => import('@/components/insights/InsightsSection'));

const faviconUri = `data:image/svg+xml;utf8,${encodeURIComponent(faviconRaw)}`;

/** Anti-flicker delay: the busy overlay only appears if a load is still pending after this. */
const SWITCH_OVERLAY_DELAY_MS = 200;

/**
 * Formats an HTTP error response when loading a specific historical run into a user-friendly message.
 *
 * @param resp - Failed HTTP fetch response.
 * @param runId - Identifier of the requested run.
 * @returns Human-readable error message.
 */
async function formatRunFetchError(resp: Response, runId: string): Promise<string> {
  if (resp.status === 404) {
    return `Execution run "${runId}" not found in history.`;
  }
  const errBody = (await resp.json().catch(() => null)) as { error?: string } | null;
  if (resp.status === 403) {
    return (
      errBody?.error ||
      `Access denied (403): Run "${runId}" belongs to a different project than the configured API key.`
    );
  }
  if (resp.status === 400) {
    return errBody?.error || `Invalid request (400) for run "${runId}".`;
  }
  return `Server returned status ${resp.status} for run ${runId}`;
}

/**
 * Reads the dashboard's project and run filters from the address bar.
 *
 * Offline single-file reports have no API to scope by, so both filters read as empty there.
 *
 * @returns The `projectId` and `runId` query parameters, or empty strings when absent.
 */
function readUrlFilters(): { projectId: string; runId: string } {
  if (typeof window === 'undefined' || window.location.protocol === 'file:') {
    return { projectId: '', runId: '' };
  }
  const params = new URLSearchParams(window.location.search);
  return { projectId: params.get('projectId') ?? '', runId: params.get('runId') ?? '' };
}

/**
 * Picks the newest run from a history dataset without relying on the array's ordering.
 *
 * @param runs - History runs in whatever order the API returned them.
 * @returns The run with the latest `started_at`, or undefined when the dataset is empty.
 */
function pickLatestRun(runs: HistoryRun[] | undefined): HistoryRun | undefined {
  if (!runs || runs.length === 0) return undefined;
  return runs.reduce((newest, run) =>
    String(run.started_at ?? '') > String(newest.started_at ?? '') ? run : newest
  );
}
declare global {
  interface WindowEventMap {
    'zen:expand-all': CustomEvent<void>;
    'zen:collapse-all': CustomEvent<void>;
    'zen:open-quick-switcher': CustomEvent<void>;
    'zen:close-quick-switcher': CustomEvent<void>;
  }
}

/** Tailwind's `lg` breakpoint — viewports narrower than this start with the sidebar collapsed. */
const LG_BREAKPOINT = 1024;

/**
 * Decides the initial sidebar state: start collapsed when the viewport is
 * narrower than the lg breakpoint so small screens get full content width.
 *
 * @returns True when the sidebar should start collapsed.
 */
function shouldStartCollapsed(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < LG_BREAKPOINT;
}

/**
 * Zen Reports root application component. Loads run history, manages tab state, theming,
 * keyboard shortcuts, and renders the dashboard layout.
 *
 * @returns The rendered root application component.
 */
export default function App() {
  const isSummaryView = useMemo(() => {
    if (typeof window === 'undefined') return false;

    const params = new URLSearchParams(window.location.search);

    return params.get('view') === 'summary' || Boolean(window.__ZEN_SUMMARY_ONLY__);
  }, []);

  const [activeTabState, setActiveTabState] = useState<TabKey>('overview');
  const contentContainerRef = useRef<HTMLDivElement>(null);
  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [historyData, setHistoryData] = useState<HistoryData | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [projects, setProjects] = useState<RemoteProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    () => readUrlFilters().projectId
  );
  const [zenConfig, setZenConfig] = useState<Record<string, unknown> | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(shouldStartCollapsed);
  const [isRunSwitcherOpen, setIsRunSwitcherOpen] = useState(false);
  const [isConfigGeneratorOpen, setIsConfigGeneratorOpen] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);
  const initialReportData = useMemo(() => {
    if (typeof document === 'undefined') return null;

    const inlineEl = document.getElementById('report-data');
    if (inlineEl) {
      const text = inlineEl.textContent?.trim();
      if (text) {
        try {
          return JSON.parse(text) as ReportData;
        } catch {
          return null;
        }
      }
    }

    return null;
  }, []);

  const [toastNotification, setToastNotification] = useState<ToastNotification | null>(() => {
    const warnings = initialReportData?.testRun?.configWarnings;
    if (warnings && warnings.length > 0) {
      return {
        id: 'config-warnings',
        type: 'warning',
        title: 'Configuration Notice',
        message: warnings.join(' • '),
        duration: 6000,
      };
    }
    return null;
  });
  const [loadError, setLoadError] = useState<{ runId: string; message: string } | null>(null);
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Monotonic toast id source; avoids Date.now() collisions when two toasts fire in one millisecond.
  const toastIdRef = useRef(0);

  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('zen-theme');
      const normalized = toThemeMode(saved);
      if (normalized) {
        return normalized;
      }
    }

    const testRun = initialReportData?.testRun;
    const configuredTheme = testRun?.theme;

    if (configuredTheme) {
      const normalized = toThemeMode(configuredTheme);
      if (normalized) {
        return normalized;
      }
    }

    return 'bamboo';
  });

  const [darkMode, setDarkMode] = useState<'system' | 'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('zen-dark-mode');
      if (saved === 'dark' || saved === 'light' || saved === 'system') {
        return saved;
      }
    }

    return parseDarkMode(initialReportData?.testRun?.darkMode);
  });

  const [commitCopied, setCommitCopied] = useState(false);
  const [branchCopied, setBranchCopied] = useState(false);

  const applyThemeAndDarkMode = (data: ReportData) => {
    const testRun = data?.testRun;

    if (testRun) {
      if (testRun.theme && typeof window !== 'undefined' && !localStorage.getItem('zen-theme')) {
        const normalized = toThemeMode(testRun.theme);
        if (normalized) {
          setTheme(normalized);
        }
      }
      if (
        testRun.darkMode !== undefined &&
        typeof window !== 'undefined' &&
        !localStorage.getItem('zen-dark-mode')
      ) {
        setDarkMode(parseDarkMode(testRun.darkMode));
      }
    }
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.title = 'Zen Reports — Test Results';
  }, []);

  useEffect(() => {
    const applyMode = (isDark: boolean) => {
      if (isDark) {
        document.documentElement.classList.add('dark');
        document.documentElement.style.colorScheme = 'dark';
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.style.colorScheme = 'light';
      }
    };

    if (darkMode === 'system') {
      if (typeof window !== 'undefined' && window.matchMedia) {
        const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
        applyMode(mediaQuery.matches);

        const listener = (e: MediaQueryListEvent) => applyMode(e.matches);
        mediaQuery.addEventListener('change', listener);
        return () => mediaQuery.removeEventListener('change', listener);
      }
      applyMode(false);
    } else {
      applyMode(darkMode === 'dark');
    }
  }, [darkMode]);

  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      link.type = 'image/svg+xml';
      document.head.appendChild(link);
    }
    link.href = faviconUri;
  }, []);

  const [selectedRunId, setSelectedRunId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('runId');
  });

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
          applyThemeAndDarkMode(data);

          if (shouldPushState) {
            const url = new URL(window.location.href);
            url.searchParams.set('runId', runId);
            window.history.pushState({ runId }, '', url.toString());
          }

          const targetRunName =
            data.testRun?.testRunName ||
            historyData?.runs?.find((r) => r.run_id === runId)?.run_name ||
            'Selected Run';
          setToastNotification({
            id: String(++toastIdRef.current),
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
          setToastNotification({
            id: String(++toastIdRef.current),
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
        setToastNotification({
          id: String(++toastIdRef.current),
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
    applyThemeAndDarkMode(data);
    setSelectedRunId(null);
    setIsLoading(false);
    setToastNotification({
      id: String(++toastIdRef.current),
      type: 'success',
      title: 'Switched to Latest Execution Run',
      message: `Now viewing the latest run: ${data.testRun?.testRunName || 'Latest Run'}. All report data and dashboards are updated.`,
      duration: 5000,
    });
  }, []);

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
  // True while a project-scoped load is pending; drives the dimmed content and the overlay.
  const [isProjectSwitching, setIsProjectSwitching] = useState(false);
  // True once a pending load has outlasted the anti-flicker delay; drives the busy overlay.
  const [showBusyOverlay, setShowBusyOverlay] = useState(false);

  // Anti-flicker: surface the overlay only if a load is still pending after a beat.
  useEffect(() => {
    if (!isLoading && !isProjectSwitching) return;
    const timer = setTimeout(() => setShowBusyOverlay(true), SWITCH_OVERLAY_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setShowBusyOverlay(false);
    };
  }, [isLoading, isProjectSwitching]);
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
      setToastNotification({
        id: String(++toastIdRef.current),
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
        applyThemeAndDarkMode(report);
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
      } else if (nextProjectId === selectedProjectId) {
        // Same project: the filter-change effect will not refire, so load the latest run here.
        void loadLatestRun(false);
      }
      // A different project with no explicit run is owned by the filter-change effect, which loads
      // that project's latest run behind the switch overlay; loading it here too would double-fetch
      // and flash the full-page loader.
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [loadRunById, loadLatestRun, selectedProjectId]);

  useEffect(() => {
    void (async () => {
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
                applyThemeAndDarkMode(data);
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
              applyThemeAndDarkMode(data);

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
            applyThemeAndDarkMode(data);
            return;
          }
        }
      }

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

  // Fetch the project Zen config (zen.config.ts/.js)
  // so the Config Generator can reflect the active configuration even when no report
  // has been generated yet (no runs, missing outputDir).
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.protocol === 'file:') return;
    let cancelled = false;
    void (async () => {
      try {
        const resp = await fetch('./zen-config.json');
        if (!resp.ok || cancelled) return;
        const cfg = (await resp.json()) as Record<string, unknown>;
        if (!cancelled) setZenConfig(cfg);
      } catch {
        // ignore — config fallback is optional
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  const { summary, suites, projectName, testRunName, executorName, executorEmail } = useMemo(() => {
    if (!reportData?.testRun)
      return {
        summary: null,
        suites: [] as TestSuite[],
        projectName: undefined,
        testRunName: undefined,
        executorName: undefined,
        executorEmail: undefined,
      };

    return {
      summary: reportData.testRun.summary,
      suites: reportData.testRun.suites,
      projectName: reportData.testRun.projectName,
      testRunName: reportData.testRun.testRunName,
      executorName: reportData.testRun.executorName,
      executorEmail: reportData.testRun.executorEmail,
    };
  }, [reportData]);

  const projectColorMap = useMemo(() => {
    const candidates: string[] = [
      ...collectAllCases(suites).map((c) => c.project),
      ...(historyData
        ? historyData.runs.flatMap((run) => Object.keys(run.project_durations ?? {}))
        : []),
      ...(historyData?.project_trends ?? []).map((pt) => pt.project),
      ...(historyData?.flaky ?? []).map((f) => f.project),
      ...(historyData?.slowest ?? []).map((s) => s.project),
      ...(historyData?.regressions ?? []).map((r) => r.project),
    ];
    const seen = new Set<string>();
    const projects: string[] = [];
    candidates.forEach((project) => {
      if (project && !seen.has(project)) {
        seen.add(project);
        projects.push(project);
      }
    });
    return buildProjectColorMap(projects);
  }, [suites, historyData]);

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

  const failedCount = summary ? summary.failed : 0;
  const timedOutCount = summary ? summary.timedOut : 0;
  const interruptedCount = summary ? summary.interrupted || 0 : 0;

  const { notifications, unreadCount, totalCount, toggleRead, markAllAsRead, isRead } =
    useNotifications(reportData, effectiveRunId);

  const isHistoryDisabled = useMemo(() => {
    return reportData?.testRun?.enableHistory === false;
  }, [reportData]);

  const isMinimalReport = useMemo(() => {
    return Boolean(reportData?.testRun?.minimalReport);
  }, [reportData]);

  const activeTab = useMemo(() => {
    if (
      isMinimalReport &&
      (activeTabState === 'projects' ||
        activeTabState === 'history' ||
        activeTabState === 'trends' ||
        activeTabState === 'insights')
    ) {
      return 'overview';
    }

    return activeTabState;
  }, [isMinimalReport, activeTabState]);

  const availableTabs: TabKey[] = useMemo(() => {
    if (isMinimalReport) {
      return ['overview', 'suites', 'files', 'failures'];
    }
    return ['overview', 'projects', 'suites', 'files', 'failures', 'history', 'insights', 'trends'];
  }, [isMinimalReport]);

  const handleSelectTabByIndex = useCallback(
    (index: number) => {
      if (index >= 0 && index < availableTabs.length) {
        setActiveTabState(availableTabs[index]);
      }
    },
    [availableTabs]
  );

  const handleNextTab = useCallback(() => {
    const currentIndex = availableTabs.indexOf(activeTab);
    if (currentIndex >= 0) {
      const nextIndex = (currentIndex + 1) % availableTabs.length;
      setActiveTabState(availableTabs[nextIndex]);
    }
  }, [availableTabs, activeTab]);

  const handlePrevTab = useCallback(() => {
    const currentIndex = availableTabs.indexOf(activeTab);
    if (currentIndex >= 0) {
      const prevIndex = (currentIndex - 1 + availableTabs.length) % availableTabs.length;
      setActiveTabState(availableTabs[prevIndex]);
    }
  }, [availableTabs, activeTab]);

  const handleToggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const nextMode = prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system';
      if (typeof window !== 'undefined') {
        localStorage.setItem('zen-dark-mode', nextMode);
      }
      return nextMode;
    });
  }, []);

  const handleCopyCommit = useCallback(() => {
    const commitToCopy = summary?.gitCommitFull || summary?.gitCommit;
    if (!commitToCopy) return;

    copyToClipboard(commitToCopy).then((success) => {
      if (success) {
        setCommitCopied(true);
        setTimeout(() => setCommitCopied(false), 2000);
        setToastNotification({
          id: `copy-commit-${Date.now()}`,
          type: 'success',
          title: 'Copied to clipboard',
          message: `Copied full commit SHA "${commitToCopy}" to clipboard.`,
        });
      }
    });
  }, [summary?.gitCommitFull, summary?.gitCommit]);

  const handleCopyBranch = useCallback(() => {
    const branchToCopy = summary?.gitBranch;
    if (!branchToCopy) return;

    copyToClipboard(branchToCopy).then((success) => {
      if (success) {
        setBranchCopied(true);
        setTimeout(() => setBranchCopied(false), 2000);
        setToastNotification({
          id: `copy-branch-${Date.now()}`,
          type: 'success',
          title: 'Copied to clipboard',
          message: `Copied branch name "${branchToCopy}" to clipboard.`,
        });
      }
    });
  }, [summary?.gitBranch]);

  const handleActiveRunSelected = useCallback((run: HistoryRun) => {
    setToastNotification({
      id: `already-active-run-${Date.now()}`,
      type: 'info',
      title: 'Already Viewing Run',
      message: `You are already viewing "${run.run_name}".`,
      duration: 3000,
    });
  }, []);

  const handleOpenWebsite = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.open('https://zenreports.dev', '_blank', 'noopener,noreferrer');
    }
  }, []);

  const handleFocusSearch = useCallback(() => {
    const container = contentContainerRef.current;
    if (!container) return;

    const inputs = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[data-search-input="true"]')
    ).filter((el) => {
      // Must be visible and enabled
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && !el.disabled;
    });

    if (inputs.length === 0) return;

    if (inputs.length === 1) {
      inputs[0].focus();
      inputs[0].select();
      return;
    }

    // Viewport-aware search: find the search input that is closest to or within the viewport
    const viewportMiddle = window.innerHeight / 2;

    let targetInput = inputs[0];
    let minDistance = Infinity;

    for (const input of inputs) {
      const rect = input.getBoundingClientRect();
      // Distance from center of input to center of viewport
      const inputCenter = (rect.top + rect.bottom) / 2;
      const distance = Math.abs(inputCenter - viewportMiddle);

      if (distance < minDistance) {
        minDistance = distance;
        targetInput = input;
      }
    }

    targetInput.focus();
    targetInput.select();
  }, []);

  const handleScrollToTop = useCallback(() => {
    if (contentContainerRef.current) {
      contentContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handlePaginationStep = useCallback((direction: 'prev' | 'next') => {
    const container = contentContainerRef.current;
    if (!container) return;

    const footers = Array.from(
      container.querySelectorAll<HTMLElement>('[data-pagination-footer="true"]')
    ).filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

    if (footers.length === 0) return;

    let targetFooter = footers[0];

    if (footers.length > 1) {
      // Viewport-aware selection: find the pagination footer closest to viewport vertical center
      const viewportMiddle = window.innerHeight / 2;
      let minDistance = Infinity;

      for (const footer of footers) {
        const rect = footer.getBoundingClientRect();
        const footerCenter = (rect.top + rect.bottom) / 2;
        const distance = Math.abs(footerCenter - viewportMiddle);
        if (distance < minDistance) {
          minDistance = distance;
          targetFooter = footer;
        }
      }
    }

    const buttonSelector =
      direction === 'prev' ? '[data-pagination-prev="true"]' : '[data-pagination-next="true"]';
    const btn = targetFooter.querySelector<HTMLButtonElement>(buttonSelector);
    if (!btn || btn.disabled) return;

    // Scroll past the pagination footer / table end so that the bottom border and padding are clearly visible
    const tableSection =
      targetFooter.closest('section') ||
      targetFooter.parentElement?.querySelector('table') ||
      targetFooter.previousElementSibling ||
      targetFooter;

    const sectionRect = tableSection.getBoundingClientRect();
    const bottomPadding = 32; // ensure comfortable breathing room below bottom border
    const isSectionEndVisible =
      sectionRect.bottom + bottomPadding <=
        (window.innerHeight || document.documentElement.clientHeight) && sectionRect.bottom >= 0;

    if (!isSectionEndVisible) {
      if (contentContainerRef.current) {
        // Calculate the scroll position inside the scrollable container
        const containerRect = contentContainerRef.current.getBoundingClientRect();
        const targetScrollTop =
          contentContainerRef.current.scrollTop +
          (sectionRect.bottom - containerRect.bottom) +
          bottomPadding;
        contentContainerRef.current.scrollTo({
          top: targetScrollTop,
          behavior: 'smooth',
        });
      } else {
        targetFooter.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    }

    // Trigger subtle body flash animation on the table
    const tableEl =
      targetFooter.closest('section')?.querySelector('table') ||
      targetFooter.parentElement?.querySelector('table');
    if (tableEl) {
      if (flashTimeoutRef.current) {
        clearTimeout(flashTimeoutRef.current);
      }
      tableEl.classList.remove('animate-page-flash');
      // trigger reflow to restart css animation
      void tableEl.offsetWidth;
      tableEl.classList.add('animate-page-flash');
      flashTimeoutRef.current = setTimeout(() => {
        tableEl.classList.remove('animate-page-flash');
      }, 400);
    }

    btn.click();
  }, []);

  // Listen to mouse/manual page change events from PaginationFooter to trigger the subtle table body flash animation
  useEffect(() => {
    const handleCustomPageChange = () => {
      // Find the table that was likely affected and apply flash animation
      const activeElement = document.activeElement;
      const targetFooter =
        activeElement?.closest('[data-pagination-footer="true"]') ||
        document.querySelector('[data-pagination-footer="true"]');
      const tableEl =
        targetFooter?.closest('section')?.querySelector('table') ||
        targetFooter?.parentElement?.querySelector('table') ||
        document.querySelector('table');

      if (tableEl) {
        if (flashTimeoutRef.current) {
          clearTimeout(flashTimeoutRef.current);
        }
        tableEl.classList.remove('animate-page-flash');
        void tableEl.offsetWidth;
        tableEl.classList.add('animate-page-flash');
        flashTimeoutRef.current = setTimeout(() => {
          tableEl.classList.remove('animate-page-flash');
        }, 400);
      }
    };

    window.addEventListener('zen:page-change', handleCustomPageChange);
    return () => {
      window.removeEventListener('zen:page-change', handleCustomPageChange);
      if (flashTimeoutRef.current) {
        clearTimeout(flashTimeoutRef.current);
      }
    };
  }, []);

  const handleCycleTheme = useCallback(() => {
    const themes: ThemeMode[] = ['bamboo', 'lotus', 'oasis'];
    setTheme((prev) => {
      const currentIndex = themes.indexOf(prev);
      const nextTheme = themes[(currentIndex + 1) % themes.length];
      if (typeof window !== 'undefined') {
        localStorage.setItem('zen-theme', nextTheme);
      }
      return nextTheme;
    });
  }, []);

  // Builds the Config Generator "active configuration". Prefers the resolved run config
  // from the loaded report data; falls back to the project Zen config file when no report
  // configured values instead of built-in defaults.
  const activeConfig = useMemo<ConfigGeneratorModalProps['activeConfig']>(() => {
    const tr = reportData?.testRun;

    if (tr) {
      return {
        outputDir: tr.outputDir,
        isCustomOutputDir: tr.isCustomOutputDir,
        projectName: tr.projectName,
        testRunName: tr.rawTestRunName || tr.testRunName,
        testEnvironment:
          tr.summary.testEnvironment && tr.summary.testEnvironment !== DEFAULT_TEST_ENVIRONMENT
            ? tr.summary.testEnvironment
            : undefined,
        theme: normalizeTheme(tr.theme) ?? undefined,
        isCustomTheme: tr.isCustomTheme,
        darkMode: tr.darkMode,
        isCustomDarkMode: tr.isCustomDarkMode,
        singleSummaryFile: tr.singleSummaryFile,
        minimalReport: tr.minimalReport,
        enableHistory: tr.enableHistory,
        history: tr.history,
        openAutomatically: tr.openAutomatically,
      };
    }

    if (zenConfig) {
      return {
        outputDir: typeof zenConfig.outputDir === 'string' ? zenConfig.outputDir : undefined,
        isCustomOutputDir: typeof zenConfig.outputDir === 'string',
        projectName: typeof zenConfig.projectName === 'string' ? zenConfig.projectName : undefined,
        testRunName: typeof zenConfig.testRunName === 'string' ? zenConfig.testRunName : undefined,
        theme:
          typeof zenConfig.theme === 'string'
            ? (normalizeTheme(zenConfig.theme) ?? undefined)
            : undefined,
        isCustomTheme: typeof zenConfig.theme === 'string' && zenConfig.theme !== 'Bamboo',
        darkMode:
          typeof zenConfig.darkMode === 'string' || typeof zenConfig.darkMode === 'boolean'
            ? (zenConfig.darkMode as 'system' | 'light' | 'dark' | boolean)
            : undefined,
        isCustomDarkMode:
          (typeof zenConfig.darkMode === 'string' || typeof zenConfig.darkMode === 'boolean') &&
          zenConfig.darkMode !== 'system',
        singleSummaryFile:
          typeof zenConfig.singleSummaryFile === 'boolean'
            ? zenConfig.singleSummaryFile
            : undefined,
        minimalReport:
          typeof zenConfig.minimalReport === 'boolean' ? zenConfig.minimalReport : undefined,
        enableHistory:
          typeof zenConfig.enableHistory === 'string' ||
          typeof zenConfig.enableHistory === 'boolean'
            ? (zenConfig.enableHistory as 'auto' | boolean)
            : undefined,
        history:
          zenConfig.history && typeof zenConfig.history === 'object'
            ? (zenConfig.history as HistoryConfig)
            : undefined,
        openAutomatically:
          typeof zenConfig.openAutomatically === 'string'
            ? (zenConfig.openAutomatically as 'always' | 'never' | 'on-failure-only')
            : undefined,
        testEnvironment:
          typeof zenConfig.testEnvironment === 'string' &&
          zenConfig.testEnvironment.trim().length > 0
            ? zenConfig.testEnvironment
            : undefined,
      };
    }

    return {};
  }, [reportData, zenConfig]);

  const isAnyModalOpen =
    isRunSwitcherOpen || isConfigGeneratorOpen || isShortcutsModalOpen || isNotificationCenterOpen;

  useKeyboardShortcuts({
    onToggleSidebar: () => setIsCollapsed((prev) => !prev),
    onSelectTabByIndex: handleSelectTabByIndex,
    onNextTab: handleNextTab,
    onPrevTab: handlePrevTab,
    onToggleDarkMode: handleToggleDarkMode,
    onCycleTheme: handleCycleTheme,
    /**
     * Opens the full run switcher modal and closes the quick switcher dropdown so both
     * keydown handlers are never active at the same time.
     *
     * @returns {void} No return value; dispatches the 'zen:close-quick-switcher' window event
     * and sets the run switcher modal open state to true when at least one run exists.
     */
    onOpenRunSwitcher: () => {
      if (historyData && historyData.runs && historyData.runs.length > 0) {
        window.dispatchEvent(new CustomEvent('zen:close-quick-switcher'));
        setIsRunSwitcherOpen(true);
      }
    },
    /**
     * Opens the header quick run switcher dropdown.
     *
     * @returns {void} No return value; dispatches the 'zen:open-quick-switcher' window event when multiple runs exist.
     */
    onOpenRunSwitcherQuick: () => {
      if (historyData && historyData.runs && historyData.runs.length > 1) {
        window.dispatchEvent(new CustomEvent('zen:open-quick-switcher'));
      }
    },
    onOpenConfigGenerator: () => setIsConfigGeneratorOpen(true),
    onOpenNotifications: () => setIsNotificationCenterOpen(true),
    onOpenHelp: () => setIsShortcutsModalOpen(true),
    onCopyCommit: handleCopyCommit,
    onCopyBranch: handleCopyBranch,
    onOpenWebsite: handleOpenWebsite,
    onFocusSearch: handleFocusSearch,
    onScrollToTop: handleScrollToTop,
    onPrevPage: () => handlePaginationStep('prev'),
    onNextPage: () => handlePaginationStep('next'),
    onExpandAll: () => {
      if (activeTab === 'suites' || activeTab === 'failures') {
        window.dispatchEvent(new CustomEvent('zen:expand-all'));
      }
    },
    onCollapseAll: () => {
      if (activeTab === 'suites' || activeTab === 'failures') {
        window.dispatchEvent(new CustomEvent('zen:collapse-all'));
      }
    },
    isModalOpen: isAnyModalOpen,
  });

  useEffect(() => {
    if (contentContainerRef.current) {
      contentContainerRef.current.scrollTop = 0;
    }
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, [activeTab]);

  /** Single root element for the app layout */
  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      {/* Sidebar - hidden in summary view */}
      {!isSummaryView && (
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTabState}
          isCollapsed={isCollapsed}
          setIsCollapsed={setIsCollapsed}
          failedCount={failedCount}
          timedOutCount={timedOutCount}
          interruptedCount={interruptedCount}
          isHistoryDisabled={isHistoryDisabled}
          isMinimalReport={isMinimalReport}
          notificationCount={unreadCount}
          totalNotificationCount={totalCount}
          onOpenNotifications={() => setIsNotificationCenterOpen(true)}
          onOpenConfigGenerator={() => setIsConfigGeneratorOpen(true)}
          onOpenHelp={() => setIsShortcutsModalOpen(true)}
        />
      )}

      {/* Main Content */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
        {/* Top Bar with Project/Run Name & Theme Switch */}
        <Header
          projectName={projectName}
          testRunName={testRunName}
          executorName={executorName}
          executorEmail={executorEmail}
          summary={summary}
          historyData={historyData}
          currentRunId={effectiveRunId}
          isSummaryView={isSummaryView}
          onSelectRun={handleSelectRun}
          onOpenFullRunSwitcher={() => setIsRunSwitcherOpen(true)}
          onActiveRunSelected={handleActiveRunSelected}
          onCopyBranch={handleCopyBranch}
          branchCopied={branchCopied}
          onCopyCommit={handleCopyCommit}
          commitCopied={commitCopied}
          theme={theme}
          onThemeChange={(t) => {
            const normalized = toThemeMode(t);
            if (normalized) {
              setTheme(normalized);
              if (typeof window !== 'undefined') {
                localStorage.setItem('zen-theme', normalized);
              }
            }
          }}
          darkMode={darkMode}
          onDarkModeChange={(mode) => {
            setDarkMode(mode);
            localStorage.setItem('zen-dark-mode', mode);
          }}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={handleSelectProject}
        />

        {historyError && (
          <div
            role="alert"
            className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2.5 text-xs text-danger sm:mx-6"
          >
            <div className="flex items-center gap-2">
              <svg
                className="size-4 shrink-0 text-danger"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
                />
              </svg>
              <div>
                <span className="font-semibold">Remote history unavailable: </span>
                <span>{historyError}</span>
                {reportData && (
                  <p className="mt-0.5 text-[11px] opacity-80">
                    Showing the latest run from the local report.
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setHistoryError(null)}
              aria-label="Dismiss error"
              className="shrink-0 rounded px-2 py-0.5 text-xs font-medium hover:bg-danger/20"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={contentContainerRef}
            aria-busy={isProjectSwitching}
            className={`flex-1 overflow-auto transition-opacity duration-150${
              isLoading || isProjectSwitching ? ' pointer-events-none opacity-50' : ''
            }`}
          >
            <div className="mx-auto max-w-full px-6 pt-6 pb-8 sm:px-8 sm:pt-8">
              {!isLoading && loadError && (
                <div className="flex items-center justify-center py-16 text-center">
                  <div className="w-full max-w-md rounded-xl border border-danger-500/30 bg-surface-50 p-8 shadow-sm dark:bg-surface-100/40">
                    <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-danger-500/10 text-danger-500 ring-1 ring-danger-500/20">
                      <svg
                        className="size-7"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={1.75}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
                        />
                      </svg>
                    </div>
                    <h3 className="text-lg font-bold text-text-ink dark:text-text-on-primary">
                      Test Run Not Found
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-text-body-mid">
                      Could not load execution run{' '}
                      <code className="rounded bg-surface-200/60 px-1.5 py-0.5 font-mono text-xs text-text-ink dark:bg-surface-200 dark:text-text-on-primary">
                        {loadError.runId}
                      </code>
                      . {loadError.message}
                    </p>
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => void loadLatestRun(true)}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-accent-blue px-4 py-2 text-xs font-bold text-text-on-primary shadow-xs transition-colors hover:bg-accent-blue/90 dark:text-surface-950"
                      >
                        <svg
                          className="size-3.5"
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
                        <span>Return to Latest Run</span>
                      </button>
                      {historyData && historyData.runs && historyData.runs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setIsRunSwitcherOpen(true)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface-100 px-3.5 py-2 text-xs font-semibold text-text-ink transition-colors hover:bg-surface-200 dark:bg-surface-200 dark:text-text-on-primary dark:hover:bg-surface-100"
                        >
                          <span>Choose From History</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {!isLoading && !loadError && !reportData && (
                <div className="flex items-center justify-center py-24 text-center">
                  <div>
                    <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-md bg-surface-100">
                      <svg
                        className="size-8 text-text-body-mid"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={1.5}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
                        />
                      </svg>
                    </div>
                    <h3 className="text-base font-semibold text-text-ink">No report data</h3>
                    <p className="mt-1 text-sm text-text-body-mid">
                      Run your tests with Zen Reports to generate a report.
                    </p>
                  </div>
                </div>
              )}

              {!isLoading &&
                !loadError &&
                reportData &&
                (isSummaryView || activeTab === 'overview') &&
                summary && (
                  <Overview
                    summary={summary}
                    suites={suites}
                    isMinimalReport={isMinimalReport}
                    notifications={isSummaryView ? notifications : undefined}
                    unreadNotificationCount={unreadCount}
                    onOpenNotifications={() => setIsNotificationCenterOpen(true)}
                  />
                )}

              {!isLoading &&
                !loadError &&
                !isSummaryView &&
                !isMinimalReport &&
                reportData &&
                activeTab === 'projects' && (
                  <Suspense
                    fallback={
                      <div className="flex items-center justify-center py-24 text-sm text-text-body-mid">
                        Loading projects…
                      </div>
                    }
                  >
                    <ProjectsSection suites={suites} />
                  </Suspense>
                )}

              {!isLoading &&
                !loadError &&
                !isSummaryView &&
                reportData &&
                activeTab === 'suites' && <SuitesSection suites={suites} />}

              {!isLoading &&
                !loadError &&
                !isSummaryView &&
                reportData &&
                activeTab === 'files' && (
                  <FilesSection
                    suites={suites}
                    isMinimalReport={isMinimalReport}
                    testRunName={testRunName}
                  />
                )}

              {!isLoading &&
                !loadError &&
                !isSummaryView &&
                reportData &&
                activeTab === 'failures' && (
                  <FailuresSection
                    suites={suites}
                    failedCount={failedCount}
                    timedOutCount={timedOutCount}
                    interruptedCount={interruptedCount}
                  />
                )}

              {!isLoading &&
                !loadError &&
                reportData &&
                !isSummaryView &&
                !isMinimalReport &&
                activeTab === 'trends' && (
                  <Suspense
                    fallback={
                      <div className="flex items-center justify-center py-24 text-sm text-text-body-mid">
                        Loading trends…
                      </div>
                    }
                  >
                    <TrendsSection
                      history={historyData}
                      suites={suites}
                      projectColorMap={projectColorMap}
                      isHistoryDisabled={isHistoryDisabled}
                    />
                  </Suspense>
                )}

              {!isLoading &&
                !loadError &&
                reportData &&
                !isSummaryView &&
                !isMinimalReport &&
                activeTab === 'insights' && (
                  <Suspense
                    fallback={
                      <div className="flex items-center justify-center py-24 text-sm text-text-body-mid">
                        Loading insights…
                      </div>
                    }
                  >
                    <InsightsSection history={historyData} isHistoryDisabled={isHistoryDisabled} />
                  </Suspense>
                )}

              {!isLoading &&
                !loadError &&
                reportData &&
                !isSummaryView &&
                !isMinimalReport &&
                activeTab === 'history' && (
                  <HistorySection
                    history={historyData}
                    isHistoryDisabled={isHistoryDisabled}
                    onSelectRun={handleSelectRun}
                    selectedRunId={effectiveRunId}
                  />
                )}
            </div>
          </div>
          {showBusyOverlay && (isLoading || isProjectSwitching) && (
            <SwitchOverlay message={isLoading ? 'Loading report…' : 'Switching project…'} />
          )}
        </div>
      </main>

      <BackToTopButton activeTab={activeTab} />

      <Toast
        key={toastNotification?.id ?? 'none'}
        notification={toastNotification}
        onDismiss={() => setToastNotification(null)}
      />

      {(historyData?.runs || historyError) && (
        <RunSwitcherModal
          isOpen={isRunSwitcherOpen}
          onClose={() => setIsRunSwitcherOpen(false)}
          runs={historyData?.runs ?? []}
          currentRunId={effectiveRunId || ''}
          onSelectRun={(runId) => {
            handleSelectRun(runId);
            setIsRunSwitcherOpen(false);
          }}
          onActiveRunSelected={handleActiveRunSelected}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={(projectId) => {
            handleSelectProject(projectId);
          }}
          historyError={historyError}
        />
      )}

      <ConfigGeneratorModal
        isOpen={isConfigGeneratorOpen}
        onClose={() => setIsConfigGeneratorOpen(false)}
        runner={reportData?.testRun?.runner}
        activeConfig={activeConfig}
        configSource={reportData?.testRun ? 'run' : zenConfig ? 'zen-config-file' : undefined}
      />

      <ShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />

      <NotificationCenterModal
        isOpen={isNotificationCenterOpen}
        onClose={() => setIsNotificationCenterOpen(false)}
        notifications={notifications}
        unreadCount={unreadCount}
        onToggleRead={toggleRead}
        onMarkAllAsRead={markAllAsRead}
        isRead={isRead}
      />
    </div>
  );
}
