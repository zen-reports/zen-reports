import { useState, useMemo, useRef, useEffect } from 'react';
import type { ProjectStats } from '@zen-reports/zen-core/browser';
import { formatDuration } from '@zen-reports/zen-core/browser';
import LearnMoreButton from '@/components/shared/LearnMoreButton';
import TestCaseCard from '@/components/shared/TestCaseCard';
import SearchInput from '@/components/shared/SearchInput';

export interface ProjectDetailCardsProps {
  projectStats: ProjectStats[];
  onOpenGuide: () => void;
}

type SortOption = 'passRate' | 'duration' | 'flakiness' | 'total' | 'name';

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'passRate', label: 'Highest Pass Rate' },
  { value: 'duration', label: 'Longest Duration' },
  { value: 'flakiness', label: 'Most Flaky Tests' },
  { value: 'total', label: 'Most Tests' },
  { value: 'name', label: 'Project Name' },
];

export default function ProjectDetailCards({ projectStats, onOpenGuide }: ProjectDetailCardsProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('passRate');
  const [isSortOpen, setIsSortOpen] = useState(false);
  const sortContainerRef = useRef<HTMLDivElement>(null);
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isSortOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (sortContainerRef.current && !sortContainerRef.current.contains(event.target as Node)) {
        setIsSortOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsSortOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSortOpen]);

  const toggleExpand = (name: string) => {
    setExpandedProjects((prev) => ({
      ...prev,
      [name]: !prev[name],
    }));
  };

  const filteredAndSortedProjects = useMemo(() => {
    let list = projectStats.filter((p) =>
      p.name.toLowerCase().includes(searchTerm.toLowerCase().trim())
    );

    list = [...list].sort((a, b) => {
      if (sortBy === 'passRate') {
        if (b.passRate !== a.passRate) return b.passRate - a.passRate;
        return a.flakyRate - b.flakyRate;
      }
      if (sortBy === 'duration') {
        return b.totalDuration - a.totalDuration;
      }
      if (sortBy === 'flakiness') {
        return b.flakyCount - a.flakyCount;
      }
      if (sortBy === 'total') {
        return b.total - a.total;
      }
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      return 0;
    });

    return list;
  }, [projectStats, searchTerm, sortBy]);

  return (
    <div className="w-full space-y-4 rounded-md border border-border-default bg-surface-50 p-5 shadow-xs">
      {/* Cohesive Section Header & Filter Controls */}
      <div className="flex flex-col gap-3 border-b border-border-default pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h3 className="shrink-0 text-base font-bold text-text-ink dark:text-text-on-primary">
              Project Health & Breakdown
            </h3>
            {projectStats.length > 0 && (
              <span className="rounded-full border border-border-default bg-surface-100 px-2.5 py-0.5 text-xs font-semibold text-text-body-mid dark:bg-surface-100 dark:text-text-muted">
                {filteredAndSortedProjects.length} Projects
              </span>
            )}
            <LearnMoreButton onClick={onOpenGuide} />
          </div>
          <p className="mt-1 text-xs text-text-body-mid dark:text-text-muted">
            Detailed performance metrics, pass rates, and failure breakdowns per project target
          </p>
        </div>

        {projectStats.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Search projects by project name..."
              className="w-full flex-1 sm:w-80 sm:flex-initial md:w-80"
            />

            {/* Sort Dropdown */}
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-xs font-medium text-text-body-mid dark:text-text-muted">
                Sort by:
              </span>
              <div ref={sortContainerRef} className="relative inline-flex shrink-0 items-center">
                <button
                  type="button"
                  id="project-sort-button"
                  onClick={() => setIsSortOpen((prev) => !prev)}
                  aria-haspopup="true"
                  aria-expanded={isSortOpen}
                  aria-label="Sort projects"
                  className={`group inline-flex h-7.5 min-w-37.5 cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 text-xs leading-none font-medium shadow-2xs transition-all select-none focus-visible:ring-2 focus-visible:ring-accent-blue focus-visible:outline-none ${
                    isSortOpen
                      ? 'border-accent-blue bg-accent-blue/15 text-accent-blue'
                      : 'border-border-default bg-surface-100 text-text-ink hover:border-border-default hover:bg-surface-200/80 dark:bg-surface-200 dark:text-text-on-primary'
                  }`}
                >
                  <span className="truncate">
                    {SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label ?? 'Sort'}
                  </span>
                  <svg
                    className={`size-3 shrink-0 text-text-body-mid transition-transform duration-150 dark:text-text-muted ${
                      isSortOpen ? 'rotate-180 text-accent-blue' : ''
                    }`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {isSortOpen && (
                  <div
                    role="menu"
                    aria-label="Project sort options"
                    className="absolute top-full right-0 z-50 mt-1.5 w-48 animate-in rounded-lg border border-border-default bg-surface-50 py-1 text-xs shadow-xl duration-100 fade-in zoom-in-95 dark:bg-surface-100"
                  >
                    {SORT_OPTIONS.map((opt) => {
                      const isSelected = sortBy === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setSortBy(opt.value);
                            setIsSortOpen(false);
                          }}
                          className={`flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left transition-colors ${
                            isSelected
                              ? 'bg-accent-blue/10 font-semibold text-accent-blue'
                              : 'font-medium text-text-ink hover:bg-surface-100 dark:text-text-on-primary dark:hover:bg-surface-200'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {isSelected && (
                            <svg
                              className="size-3.5 shrink-0 text-accent-blue"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth={2.5}
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M4.5 12.75l6 6 9-13.5"
                              />
                            </svg>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {projectStats.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border-default bg-surface-100/50 p-6 py-12 text-center">
          <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-surface-200 text-text-muted">
            <svg
              className="size-5 text-text-body-mid dark:text-text-muted"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M3.75 4.5h16.5m-16.5 3.75h16.5"
              />
            </svg>
          </div>
          <p className="text-sm font-semibold text-text-ink dark:text-text-on-primary">
            No project data available for current run
          </p>
          <p className="mt-1 text-xs text-text-body-mid dark:text-text-muted">
            No test cases were executed or matched the criteria.
          </p>
        </div>
      ) : filteredAndSortedProjects.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border-default bg-surface-100/50 p-6 py-8 text-center">
          <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-surface-200 text-text-muted">
            <svg
              className="size-5 text-text-body-mid dark:text-text-muted"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M3.75 4.5h16.5m-16.5 3.75h16.5"
              />
            </svg>
          </div>
          <p className="text-sm font-semibold text-text-ink dark:text-text-on-primary">
            No matching projects found
          </p>
        </div>
      ) : (
        /* Projects Cards Grid */
        <div className="grid grid-cols-1 gap-4 pt-1">
          {filteredAndSortedProjects.map((project) => {
            const isExpanded = Boolean(expandedProjects[project.name]);
            const failingOrSlowCases = project.cases.filter(
              (c) => c.status === 'failed' || c.status === 'timedOut' || c.status === 'interrupted'
            );

            const speedBadge =
              project.speedMultiplier > 1.0
                ? {
                    label: `⚡ ${project.speedMultiplier}x slower than avg`,
                    color:
                      'bg-warning-500/10 text-warning-600 dark:bg-warning-500/20 dark:text-warning-500 border-warning-500/40 dark:border-warning-500/30',
                    tooltip: `Average test duration is ${project.speedMultiplier}x longer than overall run average`,
                  }
                : project.speedMultiplier < 1.0
                  ? {
                      label: `⚡ ${project.speedMultiplier}x faster than avg`,
                      color:
                        'bg-success-500/10 text-success-600 dark:bg-success-500/20 dark:text-success-500 border-success-500/40 dark:border-success-500/30',
                      tooltip: `Average test duration is ${project.speedMultiplier}x shorter than overall run average`,
                    }
                  : {
                      label: '⚡ 1.0x avg speed',
                      color:
                        'bg-surface-100/80 text-text-body-mid dark:text-text-muted border-border-chart dark:border-border-default',
                      tooltip: 'Average test duration matches overall run average',
                    };

            // Pass rate styling
            const passRateColor =
              project.passRate >= 90
                ? 'text-success-600 dark:text-success-500 bg-success-50 dark:bg-success-500/20'
                : project.passRate >= 75
                  ? 'text-warning-600 dark:text-warning-500 bg-warning-50 dark:bg-warning-500/20'
                  : 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-500/20';

            const progressBarColor =
              project.passRate >= 90
                ? 'bg-success-500'
                : project.passRate >= 75
                  ? 'bg-warning-500'
                  : 'bg-red-500';

            return (
              <div
                key={project.name}
                className="overflow-hidden rounded-md border border-border-default bg-surface-100/60 shadow-xs transition-all duration-150 dark:bg-surface-100/40"
              >
                {/* Card Main Header */}
                <div className="p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border-default bg-surface-100 dark:bg-surface-200">
                        <svg
                          className="size-5 text-accent-blue"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={1.5}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M12 21a9 9 0 100-18 9 9 0 000 18z"
                          />
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M15.414 8.586l-2.828 5.657-5.657 2.828 2.828-5.657 5.657-2.828z"
                          />
                        </svg>
                      </div>
                      <div>
                        <h4 className="flex items-center gap-2 text-base font-bold text-text-ink dark:text-text-on-primary">
                          <span>{project.name}</span>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${speedBadge.color}`}
                            title={speedBadge.tooltip}
                          >
                            {speedBadge.label}
                          </span>
                        </h4>
                        <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
                          {project.total} Tests executed across {project.uniqueFiles} spec files
                        </p>
                      </div>
                    </div>

                    {/* Pass Rate Badge */}
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="flex h-10 flex-col justify-center text-right">
                        <span className="block text-[11px] leading-tight font-medium text-text-body-mid dark:text-text-muted">
                          Pass Rate
                        </span>
                        <span className="block text-base leading-tight font-extrabold text-text-ink dark:text-text-on-primary">
                          {project.passRate}%
                        </span>
                      </div>
                      <div
                        className={`flex h-10 min-w-14 items-center justify-center rounded-md px-3 text-sm font-bold ${passRateColor}`}
                      >
                        {project.passed + project.flakyCount}/{project.total}
                      </div>
                    </div>
                  </div>

                  {/* Pass Rate Progress Bar */}
                  <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-surface-200">
                    <div
                      className={`h-full ${progressBarColor} transition-all duration-300`}
                      style={{ width: `${project.passRate}%` }}
                    />
                  </div>

                  {/* Status & Performance Metrics Pills Grid */}
                  <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
                    {/* Status Breakdown Pills */}
                    <div className="flex flex-col justify-between rounded-md border border-border-default bg-canvas px-3 py-2 shadow-2xs dark:bg-canvas">
                      <span className="block text-[10px] font-semibold text-text-muted uppercase">
                        Status Breakdown
                      </span>
                      <div className="mt-1 space-y-0.5 leading-tight font-medium">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-success-600 dark:text-success-500">
                            {project.passed} Passed
                          </span>
                          {project.flakyCount > 0 && (
                            <span className="font-bold text-warning-600 dark:text-warning-500">
                              • {project.flakyCount} Flaky
                            </span>
                          )}
                          {project.skipped > 0 && (
                            <span className="text-text-muted">• {project.skipped} Skipped</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {project.failed === 0 &&
                          project.timedOut === 0 &&
                          project.interrupted === 0 ? (
                            <span className="text-[11px] text-text-muted">0 Failures</span>
                          ) : (
                            <>
                              {project.failed > 0 && (
                                <span className="font-bold text-red-700 dark:text-red-400">
                                  {project.failed} Failed
                                </span>
                              )}
                              {project.timedOut > 0 && (
                                <span className="font-bold text-rose-800 dark:text-rose-300">
                                  {project.failed > 0 ? '• ' : ''}
                                  {project.timedOut} Timed Out
                                </span>
                              )}
                              {project.interrupted > 0 && (
                                <span className="font-bold text-orange-800 dark:text-orange-300">
                                  {project.failed > 0 || project.timedOut > 0 ? '• ' : ''}
                                  {project.interrupted} Interrupted
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Duration & Latency */}
                    <div className="flex flex-col justify-between rounded-md border border-border-default bg-canvas px-3 py-2 shadow-2xs dark:bg-canvas">
                      <span className="block text-[10px] font-semibold text-text-muted uppercase">
                        Total Duration
                      </span>
                      <div className="mt-1">
                        <span className="block leading-tight font-bold text-text-ink dark:text-text-on-primary">
                          {formatDuration(project.totalDuration)}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-tight text-text-muted">
                          Cumulative
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col justify-between rounded-md border border-border-default bg-canvas px-3 py-2 shadow-2xs dark:bg-canvas">
                      <span className="block text-[10px] font-semibold text-text-muted uppercase">
                        Avg / Test
                      </span>
                      <div className="mt-1">
                        <span className="block leading-tight font-bold text-text-ink dark:text-text-on-primary">
                          {formatDuration(project.avgDuration)}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-tight text-text-muted">
                          Per executed
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col justify-between rounded-md border border-border-default bg-canvas px-3 py-2 shadow-2xs dark:bg-canvas">
                      <span className="block text-[10px] font-semibold text-text-muted uppercase">
                        P95 Latency
                      </span>
                      <div className="mt-1">
                        <span className="block leading-tight font-bold text-text-ink dark:text-text-on-primary">
                          {formatDuration(project.p95Duration)}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-tight text-text-muted">
                          95th percentile
                        </span>
                      </div>
                    </div>

                    {/* Flakiness */}
                    <div className="flex flex-col justify-between rounded-md border border-border-default bg-canvas px-3 py-2 shadow-2xs dark:bg-canvas">
                      <span className="block text-[10px] font-semibold text-text-muted uppercase">
                        Flaky / Retries
                      </span>
                      <div className="mt-1">
                        <span
                          className={`block leading-tight font-bold ${
                            project.flakyCount > 0
                              ? 'text-warning-600 dark:text-warning-500'
                              : 'text-text-ink dark:text-text-on-primary'
                          }`}
                        >
                          {project.flakyCount} Flaky
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-tight text-text-muted">
                          {project.flakyRate}% Flaky Rate
                        </span>
                      </div>
                    </div>

                    {/* Scope & Tags */}
                    <div className="flex flex-col justify-between rounded-md border border-border-default bg-canvas px-3 py-2 shadow-2xs dark:bg-canvas">
                      <span className="block text-[10px] font-semibold text-text-muted uppercase">
                        Scope & Tags
                      </span>
                      <div className="mt-1">
                        <span className="block leading-tight font-bold text-text-ink dark:text-text-on-primary">
                          {project.uniqueFiles} {project.uniqueFiles === 1 ? 'File' : 'Files'}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-tight text-text-muted">
                          {project.uniqueTagsCount} {project.uniqueTagsCount === 1 ? 'Tag' : 'Tags'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Expand Toggle for Failing/Slow Tests */}
                  {failingOrSlowCases.length > 0 && (
                    <div className="mt-3 flex items-center">
                      <button
                        type="button"
                        onClick={() => toggleExpand(project.name)}
                        className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-accent-blue transition-colors hover:text-accent-blue/80"
                      >
                        <svg
                          className={`size-4 transition-transform duration-200 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M19.5 8.25l-7.5 7.5-7.5-7.5"
                          />
                        </svg>
                        <span>{isExpanded ? 'Hide Failures' : 'View Failures'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Expandable Failure Cases Container */}
                {isExpanded && failingOrSlowCases.length > 0 && (
                  <div className="space-y-3 border-t border-border-default bg-canvas p-4">
                    <h5 className="mb-2 text-xs font-bold tracking-wider text-text-muted uppercase">
                      Failed / Timed Out Cases in {project.name}
                    </h5>
                    <div className="space-y-2">
                      {failingOrSlowCases.map((tc) => (
                        <TestCaseCard
                          key={`${tc.project}-${tc.fileName}-${tc.title}`}
                          testCase={tc}
                          showSteps={true}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
