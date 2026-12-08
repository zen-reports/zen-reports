import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import type { FailedTest } from '@zen-reports/zen-core/browser';
import { getErrorSignature } from '@zen-reports/zen-core/browser';
import TestCaseCard from '@/components/shared/TestCaseCard';

export interface FailureListProps {
  failedTests: FailedTest[];
  hasSuites?: boolean;
  totalFailuresCount?: number;
  onResetFilters?: () => void;
}

type GroupByMode = 'file' | 'signature';

interface ErrorClusterGroup {
  hash: string;
  shortHash: string;
  representativeMessage: string;
  tests: FailedTest[];
  filesCount: number;
  projectsCount: number;
}

/**
 * List component rendering test failures grouped either by spec file or by error signature cluster.
 *
 * @param props - Failure list properties.
 * @param props.failedTests - Array of failed test objects.
 * @param props.hasSuites - Whether any test suites were executed in the run.
 * @param props.totalFailuresCount - Total unfiltered failure count if filters are active.
 * @param props.onResetFilters - Callback to reset active filters.
 * @returns The rendered failure list component.
 */
export default function FailureList({
  failedTests,
  hasSuites = true,
  totalFailuresCount,
  onResetFilters,
}: FailureListProps) {
  const [groupBy, setGroupBy] = useState<GroupByMode>('file');

  // Group failed tests by fileName
  const groupedByFile = useMemo(() => {
    const groups: { [fileName: string]: FailedTest[] } = {};
    for (const test of failedTests) {
      const file = test.fileName || 'Unknown file';
      if (!groups[file]) {
        groups[file] = [];
      }
      groups[file].push(test);
    }
    return groups;
  }, [failedTests]);

  const fileNames = useMemo(() => Object.keys(groupedByFile).sort(), [groupedByFile]);

  // Group failed tests by Error Signature (SHA-256 cluster)
  const groupedBySignature = useMemo(() => {
    const clusters: Record<string, ErrorClusterGroup> = {};

    for (const test of failedTests) {
      const { hash, shortHash, representativeMessage } = getErrorSignature(test);

      if (!clusters[hash]) {
        clusters[hash] = {
          hash,
          shortHash,
          representativeMessage,
          tests: [],
          filesCount: 0,
          projectsCount: 0,
        };
      }
      clusters[hash].tests.push(test);
    }

    const clusterList = Object.values(clusters);
    for (const c of clusterList) {
      const files = new Set(c.tests.map((t) => t.fileName));
      const projects = new Set(c.tests.map((t) => t.testCase.project).filter(Boolean));
      c.filesCount = files.size;
      c.projectsCount = projects.size;
    }

    // Sort clusters by highest impact (most failed tests) first
    return clusterList.sort((a, b) => b.tests.length - a.tests.length);
  }, [failedTests]);

  // Track expanded state for sections
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const toggleExpanded = (key: string) => {
    setExpandedKeys((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const currentGroupKeys = useMemo(() => {
    return groupBy === 'file' ? fileNames : groupedBySignature.map((c) => c.hash);
  }, [groupBy, fileNames, groupedBySignature]);

  const isAllExpanded = useMemo(() => {
    return currentGroupKeys.length > 0 && currentGroupKeys.every((k) => expandedKeys[k]);
  }, [currentGroupKeys, expandedKeys]);

  const isAllCollapsed = useMemo(() => {
    return (
      currentGroupKeys.length === 0 ||
      currentGroupKeys.every((k) => expandedKeys[k] === false) ||
      Object.keys(expandedKeys).length === 0
    );
  }, [currentGroupKeys, expandedKeys]);

  const handleExpandAll = useCallback(() => {
    if (isAllExpanded || currentGroupKeys.length === 0) return;
    const updated: Record<string, boolean> = {};
    for (const k of currentGroupKeys) {
      updated[k] = true;
    }
    setExpandedKeys(updated);
  }, [isAllExpanded, currentGroupKeys]);

  const handleCollapseAll = useCallback(() => {
    if (isAllCollapsed || currentGroupKeys.length === 0) return;
    const updated: Record<string, boolean> = {};
    for (const k of currentGroupKeys) {
      updated[k] = false;
    }
    setExpandedKeys(updated);
  }, [isAllCollapsed, currentGroupKeys]);

  // Listen for global X (expand) and S (collapse) custom events
  useEffect(() => {
    const onExpand = () => handleExpandAll();
    const onCollapse = () => handleCollapseAll();

    window.addEventListener('zen:expand-all', onExpand);
    window.addEventListener('zen:collapse-all', onCollapse);
    return () => {
      window.removeEventListener('zen:expand-all', onExpand);
      window.removeEventListener('zen:collapse-all', onCollapse);
    };
  }, [handleExpandAll, handleCollapseAll]);

  const groupByContainerRef = useRef<HTMLDivElement>(null);
  const groupByButtonsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const [groupByIndicator, setGroupByIndicator] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    opacity: number;
  }>({ left: 0, top: 0, width: 0, height: 0, opacity: 0 });

  useEffect(() => {
    const updateIndicator = () => {
      const container = groupByContainerRef.current;
      const activeButton = groupByButtonsRef.current[groupBy];
      if (!container || !activeButton) return;

      const containerRect = container.getBoundingClientRect();
      const activeRect = activeButton.getBoundingClientRect();

      setGroupByIndicator({
        left: activeRect.left - containerRect.left - container.clientLeft,
        top: activeRect.top - containerRect.top - container.clientTop,
        width: activeRect.width,
        height: activeRect.height,
        opacity: 1,
      });
    };

    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [groupBy]);

  if (failedTests.length === 0) {
    if (totalFailuresCount !== undefined && totalFailuresCount > 0) {
      return (
        <div className="flex flex-col items-center justify-center rounded-md border border-border-default bg-surface-50/50 px-6 py-12 text-center dark:border-border-default dark:bg-surface-50/20">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full border border-border-default bg-surface-100 dark:bg-surface-200">
            <svg
              className="size-6 text-text-body-mid dark:text-text-muted"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.75}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"
              />
            </svg>
          </div>
          <p className="text-sm font-semibold text-text-ink dark:text-text-on-primary">
            No matching failures found
          </p>
          <p className="mt-1 max-w-md text-xs text-text-body-mid dark:text-text-muted">
            No failure items match your search query or selected filter criteria. Try clearing or
            adjusting your filters.
          </p>
          {onResetFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-4 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface-100 px-3 text-xs font-semibold text-text-body-mid shadow-2xs transition-colors hover:border-border-active hover:text-text-ink dark:border-border-default dark:bg-surface-100 dark:text-text-body-mid dark:hover:text-text-on-primary"
            >
              Reset filters
            </button>
          )}
        </div>
      );
    }

    if (!hasSuites) {
      return (
        <div className="flex flex-col items-center justify-center space-y-1.5 rounded-md border border-dashed border-border-default bg-surface-100/50 px-6 py-10 text-center">
          <p className="text-xs font-semibold text-text-ink dark:text-text-on-primary">
            No failures found
          </p>
          <p className="text-[11px] text-text-body-mid dark:text-text-muted">
            No test cases were executed or matched the criteria.
          </p>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-4 rounded-md border border-success-200 bg-success-50/50 p-6 shadow-sm dark:border-success-500/30 dark:bg-success-500/10">
        <svg
          className="size-8 shrink-0 text-success-500 dark:text-success-400"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <div className="text-left">
          <p className="text-sm font-semibold text-success-600 dark:text-success-400">
            No failures
          </p>
          <p className="text-xs text-text-body-mid dark:text-text-muted">
            All tests passed successfully.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Group By Mode Toggle & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-text-body-mid dark:text-text-muted">
              Group by:
            </span>
            <div
              ref={groupByContainerRef}
              className="relative inline-flex shrink-0 items-center rounded-lg border border-border-default bg-surface-100 p-0.5 text-xs font-semibold shadow-2xs dark:bg-surface-950/70"
            >
              {/* Sliding Active Pill Indicator */}
              <div
                aria-hidden="true"
                style={{
                  transform: `translate3d(${groupByIndicator.left}px, ${groupByIndicator.top}px, 0)`,
                  width: `${groupByIndicator.width}px`,
                  height: `${groupByIndicator.height}px`,
                  opacity: groupByIndicator.opacity,
                }}
                className="pointer-events-none absolute top-0 left-0 rounded-md bg-canvas shadow-xs ring-1 ring-border-default/80 transition-all duration-250 ease-[cubic-bezier(0.2,0,0,1)] dark:bg-surface-200 dark:shadow-md dark:ring-1 dark:ring-white/20"
              />

              <button
                ref={(el) => {
                  groupByButtonsRef.current['file'] = el;
                }}
                type="button"
                onClick={() => {
                  setGroupBy('file');
                  setExpandedKeys({});
                }}
                className={`relative z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors duration-150 ${
                  groupBy === 'file'
                    ? 'text-text-ink dark:text-text-on-primary'
                    : 'text-text-body-mid hover:bg-surface-200/40 hover:text-text-ink dark:text-text-muted dark:hover:text-text-on-primary'
                }`}
              >
                <svg
                  className="size-3.5 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
                  />
                </svg>
                File
              </button>
              <button
                ref={(el) => {
                  groupByButtonsRef.current['signature'] = el;
                }}
                type="button"
                onClick={() => {
                  setGroupBy('signature');
                  setExpandedKeys({});
                }}
                className={`relative z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors duration-150 ${
                  groupBy === 'signature'
                    ? 'text-text-ink dark:text-text-on-primary'
                    : 'text-text-body-mid hover:bg-surface-200/40 hover:text-text-ink dark:text-text-muted dark:hover:text-text-on-primary'
                }`}
              >
                <svg
                  className="size-3.5 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
                  />
                </svg>
                Error
              </button>
            </div>
          </div>

          <span className="border-l border-border-default pl-3 text-xs font-medium text-text-body-mid dark:border-border-subtle dark:text-text-muted">
            {groupBy === 'file' ? (
              <>
                Grouped into{' '}
                <strong className="text-text-ink dark:text-text-on-primary">
                  {fileNames.length}
                </strong>{' '}
                file{fileNames.length > 1 ? 's' : ''} ({failedTests.length} failure
                {failedTests.length > 1 ? 's' : ''})
              </>
            ) : (
              <>
                Clustered into{' '}
                <strong className="text-text-ink dark:text-text-on-primary">
                  {groupedBySignature.length}
                </strong>{' '}
                error{groupedBySignature.length > 1 ? 's' : ''} ({failedTests.length} failure
                {failedTests.length > 1 ? 's' : ''})
              </>
            )}
          </span>
        </div>

        {currentGroupKeys.length > 0 && (
          <div className="inline-flex shrink-0 items-center rounded-lg border border-border-default bg-surface-100 p-0.5 shadow-2xs">
            <button
              type="button"
              disabled={isAllExpanded}
              onClick={handleExpandAll}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                isAllExpanded
                  ? 'cursor-not-allowed text-text-body-mid opacity-40'
                  : 'cursor-pointer text-text-body-mid hover:bg-surface-200/50 hover:text-text-ink dark:hover:text-text-on-primary'
              }`}
              title={
                isAllExpanded ? 'All failures are currently expanded' : 'Expand all failures (X)'
              }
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
                  d="M19.5 8.25l-7.5 7.5-7.5-7.5"
                />
              </svg>
              <span>Expand All</span>
            </button>
            <button
              type="button"
              disabled={isAllCollapsed}
              onClick={handleCollapseAll}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                isAllCollapsed
                  ? 'cursor-not-allowed text-text-body-mid opacity-40'
                  : 'cursor-pointer text-text-body-mid hover:bg-surface-200/50 hover:text-text-ink dark:hover:text-text-on-primary'
              }`}
              title={
                isAllCollapsed
                  ? 'All failures are currently collapsed'
                  : 'Collapse all failures (S)'
              }
            >
              <svg
                className="size-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
              </svg>
              <span>Collapse All</span>
            </button>
          </div>
        )}
      </div>

      {/* Group by File Render */}
      {groupBy === 'file' &&
        fileNames.map((fileName) => {
          const tests = groupedByFile[fileName];
          const isExpanded = Boolean(expandedKeys[fileName]);

          return (
            <div
              key={fileName}
              className="overflow-hidden rounded-md bg-surface-100 shadow-sm transition-all"
            >
              <button
                type="button"
                onClick={() => toggleExpanded(fileName)}
                className="flex w-full cursor-pointer items-center justify-between p-3 text-left transition-colors select-none hover:bg-surface-50 dark:hover:bg-surface-200/30"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <svg
                    className={`size-3.5 shrink-0 text-text-body-mid transition-transform duration-200 ${
                      !isExpanded ? '-rotate-90' : ''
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
                  <span className="truncate text-sm font-bold text-text-ink dark:text-text-on-primary">
                    {fileName}
                  </span>
                </div>
                <span className="ml-3 shrink-0 rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/20 dark:text-red-400 dark:ring-1 dark:ring-red-500/40">
                  {tests.length} failed
                </span>
              </button>

              {isExpanded && (
                <div className="space-y-2 border-t border-border-default p-3">
                  {tests.map((test) => (
                    <TestCaseCard
                      key={`${test.testCase.project}-${test.testCase.fileName}-${test.testCase.title}`}
                      testCase={test.testCase}
                      showSteps={false}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}

      {/* Group by Error Signature Render */}
      {groupBy === 'signature' &&
        groupedBySignature.map((cluster) => {
          const isExpanded = Boolean(expandedKeys[cluster.hash]);

          return (
            <div
              key={cluster.hash}
              className="overflow-hidden rounded-md border border-border-default bg-surface-100 shadow-sm transition-all"
            >
              {/* Cluster Header */}
              <button
                type="button"
                onClick={() => toggleExpanded(cluster.hash)}
                className="flex w-full cursor-pointer items-start justify-between p-3.5 text-left transition-colors select-none hover:bg-surface-50 dark:hover:bg-surface-200/30"
              >
                <div className="flex min-w-0 items-start gap-3 pr-4">
                  <svg
                    className={`mt-0.5 size-4 shrink-0 text-text-body-mid transition-transform duration-200 ${
                      !isExpanded ? '-rotate-90' : ''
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
                  <div className="min-w-0 space-y-1.5">
                    {/* 1st Line: Error Message Text */}
                    <p className="line-clamp-2 text-xs font-medium break-all text-red-700 dark:text-red-400">
                      {cluster.representativeMessage}
                    </p>

                    {/* 2nd Line: Systemic Cause Badge & Impact Metrics */}
                    <div className="flex flex-wrap items-center gap-2">
                      {cluster.tests.length > 1 && (
                        <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-600/20 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-1 dark:ring-amber-500/40">
                          Shared Issue ({cluster.tests.length} tests)
                        </span>
                      )}
                      <span className="text-xs font-medium text-text-body-mid dark:text-text-muted">
                        Impacts {cluster.filesCount} file{cluster.filesCount > 1 ? 's' : ''}
                        {cluster.projectsCount > 0
                          ? `, ${cluster.projectsCount} project${cluster.projectsCount > 1 ? 's' : ''}`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <span className="shrink-0 rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/20 dark:text-red-400 dark:ring-1 dark:ring-red-500/40">
                  {cluster.tests.length} failed
                </span>
              </button>

              {/* Cluster Body */}
              {isExpanded && (
                <div className="space-y-2.5 border-t border-border-default p-3.5">
                  <div className="mb-2 text-xs font-semibold text-text-body-mid dark:text-text-muted">
                    Affected Test Cases ({cluster.tests.length}):
                  </div>
                  {cluster.tests.map((test) => (
                    <TestCaseCard
                      key={`cluster-${cluster.shortHash}-${test.testCase.project}-${test.testCase.fileName}-${test.testCase.title}`}
                      testCase={test.testCase}
                      showSteps={false}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}
