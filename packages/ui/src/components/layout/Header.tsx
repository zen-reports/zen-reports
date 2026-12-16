import HeaderRunSwitcher from '@/components/layout/HeaderRunSwitcher';
import ProjectFilterDropdown from '@/components/shared/ProjectFilterDropdown';
import ThemeControls from '@/components/layout/ThemeControls';
import { formatDateRange, formatDuration } from '@zen-reports/zen-core/browser';
import type {
  HistoryData,
  RemoteProjectSummary,
  HistoryRun,
  ResultSummary,
  ThemeMode,
} from '@zen-reports/zen-core/browser';

export interface HeaderProps {
  projectName: string | undefined;
  testRunName: string | undefined;
  executorName?: string;
  executorEmail?: string;
  summary: ResultSummary | null;
  historyData: HistoryData | null;
  currentRunId: string | null;
  isSummaryView?: boolean;
  onSelectRun: (runId: string) => void;
  onOpenFullRunSwitcher: () => void;
  onActiveRunSelected: (run: HistoryRun) => void;
  onCopyBranch: () => void;
  branchCopied: boolean;
  onCopyCommit: () => void;
  commitCopied: boolean;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  darkMode: 'system' | 'light' | 'dark';
  onDarkModeChange: (mode: 'system' | 'light' | 'dark') => void;
  projects?: RemoteProjectSummary[];
  selectedProjectId?: string;
  onSelectProject?: (projectId: string) => void;
}

interface CopyButtonProps {
  onClick: () => void;
  copied: boolean;
  title: string;
  ariaLabel: string;
}

/**
 * Clipboard-copy icon button used by the git metadata chips; flashes a check
 * icon while `copied` is true.
 *
 * @param onClick - Callback that copies the value to the clipboard and shows the toast.
 * @param copied - Whether the value was just copied, controlling the check-icon flash.
 * @param title - Tooltip text, including the copied value and the keyboard shortcut hint.
 * @param ariaLabel - Accessible label for the button.
 * @returns The rendered button element.
 */
function CopyButton({ onClick, copied, title, ariaLabel }: CopyButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex cursor-pointer items-center justify-center rounded-md p-1 text-text-muted transition-colors hover:bg-surface-200/60 hover:text-accent-blue"
      title={title}
      aria-label={ariaLabel}
    >
      {copied ? (
        <svg
          className="size-3.5 text-success-600 dark:text-success-400"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : (
        <svg
          className="size-3.5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </svg>
      )}
    </button>
  );
}

/**
 * Formats a raw execution environment code for display (e.g. 'ci' → 'CI', 'local' → 'Local').
 *
 * @param value - Raw execution environment code from the report summary.
 * @returns Display string with 'ci' uppercased and other values title-cased.
 */
function formatExecutionEnvironment(value: string): string {
  if (value.toLowerCase() === 'ci') {
    return 'CI';
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}
/**
 * Header top bar: project/run breadcrumb, quick run switcher, run metadata
 * (date range, duration, git branch/commit with copy buttons), and theme controls.
 *
 * @param projectName - Project name from the report; falls back to 'Test Execution Report'.
 * @param testRunName - Run name from the report; falls back to 'Playwright Test Reporter'.
 * @param summary - Run summary powering the date range, duration, and git metadata chips.
 * @param historyData - Run history; the quick switcher renders only when more than one run exists.
 * @param currentRunId - Id of the run currently being viewed, passed to the quick switcher.
 * @param isSummaryView - Whether the dashboard is operating in standalone summary view mode.
 * @param onSelectRun - Callback that loads the run picked from the quick switcher.
 * @param onOpenFullRunSwitcher - Callback that opens the full run switcher modal.
 * @param onActiveRunSelected - Callback shown when the already-active run is picked from the quick switcher.
 * @param onCopyBranch - Callback that copies the git branch to the clipboard and shows the toast.
 * @param branchCopied - Whether the branch was just copied, controlling the check-icon flash.
 * @param projects - Optional list of remote projects; renders the breadcrumb project switcher when more than one exists.
 * @param selectedProjectId - Currently selected project id, or empty string for all projects.
 * @param onSelectProject - Callback invoked when the user switches projects from the breadcrumb.
 * @param onCopyCommit - Callback that copies the full commit SHA to the clipboard and shows the toast.
 * @param commitCopied - Whether the commit was just copied, controlling the check-icon flash.
 * @param theme - Active dashboard theme id.
 * @param onThemeChange - Callback that applies the theme picked by the theme controls.
 * @param darkMode - Active dark-mode preference.
 * @param onDarkModeChange - Callback that applies and persists the dark-mode preference.
 * @param executorName - Name of the person or CI actor who executed the run.
 * @param executorEmail - Email of the person who executed the run.
 * @returns The rendered header element.
 */
export default function Header({
  projectName,
  testRunName,
  executorName,
  executorEmail,
  summary,
  historyData,
  currentRunId,
  isSummaryView = false,
  onSelectRun,
  onOpenFullRunSwitcher,
  onActiveRunSelected,
  onCopyBranch,
  branchCopied,
  onCopyCommit,
  commitCopied,
  theme,
  onThemeChange,
  darkMode,
  onDarkModeChange,
  projects = [],
  selectedProjectId = '',
  onSelectProject,
}: HeaderProps) {
  return (
    <header className="flex h-24 shrink-0 items-center justify-between gap-6 border-b border-border-default bg-surface-50/50 px-6 py-3 sm:px-8">
      <div className="flex h-full min-w-0 flex-col justify-between">
        {/* Row 1: Breadcrumb */}
        <div className="flex min-w-0 items-center gap-2 text-base leading-tight font-bold tracking-tight text-text-ink sm:text-lg dark:text-text-on-primary">
          {projects.length > 1 ? (
            <ProjectFilterDropdown
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={onSelectProject}
              fallbackLabel={projectName || 'Test Execution Report'}
              ariaLabel="Switch project"
              align="left"
              variant="breadcrumb"
            />
          ) : (
            <span className="truncate font-extrabold text-text-ink dark:text-text-on-primary">
              {projectName || 'Test Execution Report'}
            </span>
          )}
          <svg
            className="size-4 shrink-0 text-text-muted"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <span
            className="max-w-md truncate font-medium text-text-body-mid dark:text-text-muted"
            title={testRunName || 'Playwright Test Reporter'}
          >
            {testRunName || 'Playwright Test Reporter'}
          </span>
          {(executorName || executorEmail) && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-default bg-surface-100/80 px-2 py-0.5 text-xs font-medium text-text-ink dark:bg-white/10 dark:text-text-on-primary"
              title={
                executorName && executorEmail
                  ? `Executed by ${executorName} <${executorEmail}>`
                  : `Executed by ${executorName || executorEmail}`
              }
            >
              <svg
                className="size-3 shrink-0 text-text-muted"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z"
                />
              </svg>
              <span className="max-w-60 truncate">
                <span className="font-normal text-text-muted">Executed by </span>
                {executorName || executorEmail}
              </span>
            </span>
          )}

          {summary?.executionEnvironment && (
            <span
              data-testid="execution-environment"
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-default bg-surface-100/80 px-2 py-0.5 text-xs font-medium text-text-ink dark:bg-white/10 dark:text-text-on-primary"
              title={`Execution environment: ${formatExecutionEnvironment(summary.executionEnvironment)}`}
            >
              {summary.executionEnvironment === 'ci' ? (
                <svg
                  className="size-3 shrink-0 text-text-muted"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
                </svg>
              ) : (
                <svg
                  className="size-3 shrink-0 text-text-muted"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <rect width="20" height="14" x="2" y="3" rx="2" ry="2" />
                  <line x1="8" x2="16" y1="21" y2="21" />
                  <line x1="12" x2="12" y1="17" y2="21" />
                </svg>
              )}
              <span className="max-w-40 truncate">
                {formatExecutionEnvironment(summary.executionEnvironment)}
              </span>
            </span>
          )}
        </div>

        {/* Row 2: Controls & Metadata */}
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-xs text-text-body-mid dark:text-text-muted">
          {!isSummaryView && historyData && historyData.runs && historyData.runs.length > 1 && (
            <>
              <HeaderRunSwitcher
                currentRunId={currentRunId}
                runs={historyData.runs}
                onSelectRun={onSelectRun}
                onOpenFullModal={onOpenFullRunSwitcher}
                onActiveRunSelected={onActiveRunSelected}
              />
              <span className="font-medium text-text-muted/60 select-none">|</span>
            </>
          )}
          {summary && (
            <>
              <div className="inline-flex h-7.5 shrink-0 items-center gap-1.5 text-xs leading-none font-medium text-text-body-mid select-none dark:text-text-muted">
                <svg
                  className="size-3.5 shrink-0 text-text-muted"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                  <line x1="16" x2="16" y1="2" y2="6" />
                  <line x1="8" x2="8" y1="2" y2="6" />
                  <line x1="3" x2="21" y1="10" y2="10" />
                </svg>
                <span>{formatDateRange(summary.startTime, summary.endTime)}</span>
              </div>
              <span className="font-medium text-text-muted/60 select-none">|</span>
              <div className="inline-flex h-7.5 shrink-0 items-center gap-1.5 text-xs leading-none font-semibold text-success-700 select-none dark:text-success-400">
                <svg
                  className="size-3.5 shrink-0 text-success-600 dark:text-success-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="10" x2="14" y1="2" y2="2" />
                  <line x1="12" x2="15" y1="14" y2="11" />
                  <circle cx="12" cy="14" r="8" />
                </svg>
                <span>{formatDuration(summary.duration)}</span>
              </div>
              {(summary.gitBranch || summary.gitCommit) && (
                <>
                  {summary.gitBranch && (
                    <>
                      <span className="font-medium text-text-muted/60 select-none">|</span>
                      <div className="inline-flex h-7.5 shrink-0 items-center gap-1.5 text-xs leading-none font-semibold text-text-ink select-none dark:text-text-on-primary">
                        <svg
                          className="size-3.5 shrink-0 text-accent-blue"
                          viewBox="0 0 16 16"
                          fill="currentColor"
                        >
                          <path d="M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.493 2.493 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z" />
                        </svg>
                        <span className="max-w-56 truncate">{summary.gitBranch}</span>
                        <CopyButton
                          onClick={onCopyBranch}
                          copied={branchCopied}
                          title={`Copy branch name (${summary.gitBranch}) (b)`}
                          ariaLabel="Copy branch name"
                        />
                      </div>
                    </>
                  )}
                  {summary.gitCommit && (
                    <>
                      <span className="font-medium text-text-muted/60 select-none">|</span>
                      <div className="inline-flex h-7.5 shrink-0 items-center gap-1.5 font-mono text-xs leading-none font-semibold text-text-ink select-none dark:text-text-on-primary">
                        <svg
                          className="size-3.5 shrink-0 text-accent-blue"
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.75}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <circle cx="8" cy="8" r="3" />
                          <line x1="8" y1="1" x2="8" y2="5" />
                          <line x1="8" y1="11" x2="8" y2="15" />
                        </svg>
                        <span>{summary.gitCommit}</span>
                        <CopyButton
                          onClick={onCopyCommit}
                          copied={commitCopied}
                          title={`Copy commit SHA (${summary.gitCommitFull || summary.gitCommit}) (g)`}
                          ariaLabel="Copy commit SHA"
                        />
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex h-full shrink-0 flex-col justify-between">
        <ThemeControls
          layout="stack"
          theme={theme}
          setTheme={onThemeChange}
          darkMode={darkMode}
          setDarkMode={onDarkModeChange}
        />
      </div>
    </header>
  );
}
