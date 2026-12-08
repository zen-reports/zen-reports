import { useMemo, useState } from 'react';
import type { TestSuite, TestCase } from '@zen-reports/zen-core/browser';
import { formatDurationVerbose, getTestCaseEffectiveStatus } from '@zen-reports/zen-core/browser';
import TestCaseCard from '@/components/shared/TestCaseCard';
import TestSuiteNode from './TestSuiteNode';

export interface SuiteViewProps {
  suite: TestSuite;
  filterStatuses: string[];
  filterProjects: string[];
  filterTags: string[];
  filterFiles: string[];
  fileSearchTerm?: string;
  isOpen?: boolean;
  onToggle?: (isOpen: boolean) => void;
  forceOpen?: boolean | null;
  expandKey?: number;
}

function filterCases(
  cases: TestCase[],
  filterStatuses: string[],
  filterProjects: string[],
  filterTags: string[],
  filterFiles: string[],
  fileSearchTerm?: string,
  parentSuiteTitleMatch: boolean = false
): TestCase[] {
  const query = fileSearchTerm?.trim().toLowerCase();
  return cases.filter((c) => {
    const effectiveStatus = getTestCaseEffectiveStatus(c);
    const statusMatch = filterStatuses.length === 0 || filterStatuses.includes(effectiveStatus);
    const projectMatch = filterProjects.length === 0 || filterProjects.includes(c.project);
    const tagMatch =
      filterTags.length === 0 || (c.tags || []).some((tag) => filterTags.includes(tag));
    const fileMatch = query
      ? Boolean(
          parentSuiteTitleMatch ||
          (c.fileName && c.fileName.toLowerCase().includes(query)) ||
          (c.title && c.title.toLowerCase().includes(query))
        )
      : filterFiles.length === 0 || filterFiles.includes(c.fileName);

    return statusMatch && projectMatch && tagMatch && fileMatch;
  });
}

function filterSuite(
  suite: TestSuite,
  filterStatuses: string[],
  filterProjects: string[],
  filterTags: string[],
  filterFiles: string[],
  fileSearchTerm?: string,
  parentMatch: boolean = false
): TestSuite {
  const query = fileSearchTerm?.trim().toLowerCase();
  const currentSuiteMatch =
    parentMatch || Boolean(query && suite.title && suite.title.toLowerCase().includes(query));

  const filteredCases = filterCases(
    suite.cases,
    filterStatuses,
    filterProjects,
    filterTags,
    filterFiles,
    fileSearchTerm,
    currentSuiteMatch
  );
  const filteredSubSuites = (suite.subSuites || [])
    .map((sub) =>
      filterSuite(
        sub,
        filterStatuses,
        filterProjects,
        filterTags,
        filterFiles,
        fileSearchTerm,
        currentSuiteMatch
      )
    )
    .filter((sub) =>
      hasTestCases(
        sub,
        filterStatuses,
        filterProjects,
        filterTags,
        filterFiles,
        fileSearchTerm,
        currentSuiteMatch
      )
    );

  return {
    title: suite.title,
    cases: filteredCases,
    subSuites: filteredSubSuites.length > 0 ? filteredSubSuites : undefined,
  };
}

function hasTestCases(
  suite: TestSuite,
  filterStatuses: string[],
  filterProjects: string[],
  filterTags: string[],
  filterFiles: string[],
  fileSearchTerm?: string,
  parentMatch: boolean = false
): boolean {
  const query = fileSearchTerm?.trim().toLowerCase();
  const currentSuiteMatch =
    parentMatch || Boolean(query && suite.title && suite.title.toLowerCase().includes(query));

  const hasMatchingCases = suite.cases.some((c) => {
    const effectiveStatus = getTestCaseEffectiveStatus(c);
    const statusMatch = filterStatuses.length === 0 || filterStatuses.includes(effectiveStatus);
    const projectMatch = filterProjects.length === 0 || filterProjects.includes(c.project);
    const tagMatch =
      filterTags.length === 0 || (c.tags || []).some((tag) => filterTags.includes(tag));
    const fileMatch = query
      ? Boolean(
          currentSuiteMatch ||
          (c.fileName && c.fileName.toLowerCase().includes(query)) ||
          (c.title && c.title.toLowerCase().includes(query))
        )
      : filterFiles.length === 0 || filterFiles.includes(c.fileName);

    return statusMatch && projectMatch && tagMatch && fileMatch;
  });

  if (hasMatchingCases) return true;

  for (const sub of suite.subSuites || []) {
    if (
      hasTestCases(
        sub,
        filterStatuses,
        filterProjects,
        filterTags,
        filterFiles,
        fileSearchTerm,
        currentSuiteMatch
      )
    )
      return true;
  }

  return false;
}

function countCases(
  suite: TestSuite,
  filterStatuses: string[],
  filterProjects: string[],
  filterTags: string[],
  filterFiles: string[],
  fileSearchTerm?: string,
  parentMatch: boolean = false
): {
  total: number;
  passed: number;
  flaky: number;
  failed: number;
  skipped: number;
  timedOut: number;
  interrupted: number;
  duration: number;
} {
  const query = fileSearchTerm?.trim().toLowerCase();
  const currentSuiteMatch =
    parentMatch || Boolean(query && suite.title && suite.title.toLowerCase().includes(query));

  const cases = filterCases(
    suite.cases,
    filterStatuses,
    filterProjects,
    filterTags,
    filterFiles,
    fileSearchTerm,
    currentSuiteMatch
  );
  let total = cases.length;
  let passed = 0;
  let flaky = 0;
  let failed = 0;
  let skipped = 0;
  let timedOut = 0;
  let interrupted = 0;
  let duration = 0;

  for (const c of cases) {
    const status = getTestCaseEffectiveStatus(c);
    switch (status) {
      case 'passed':
        passed++;
        break;
      case 'flaky':
        flaky++;
        break;
      case 'failed':
        failed++;
        break;
      case 'skipped':
        skipped++;
        break;
      case 'timedOut':
        timedOut++;
        break;
      case 'interrupted':
        interrupted++;
        break;
    }

    duration +=
      c.steps && c.steps.length > 0
        ? c.steps.reduce((acc, step) => acc + (step.duration || 0), 0)
        : c.duration || 0;
  }

  for (const sub of suite.subSuites || []) {
    const subCount = countCases(
      sub,
      filterStatuses,
      filterProjects,
      filterTags,
      filterFiles,
      fileSearchTerm,
      currentSuiteMatch
    );
    total += subCount.total;
    passed += subCount.passed;
    flaky += subCount.flaky;
    failed += subCount.failed;
    skipped += subCount.skipped;
    timedOut += subCount.timedOut;
    interrupted += subCount.interrupted;
    duration += subCount.duration;
  }

  return { total, passed, flaky, failed, skipped, timedOut, interrupted, duration };
}

export default function SuiteView({
  suite,
  filterStatuses,
  filterProjects,
  filterTags,
  filterFiles,
  fileSearchTerm,
  isOpen: propIsOpen,
  onToggle,
  forceOpen,
  expandKey,
}: SuiteViewProps) {
  const [internalIsOpen, setInternalIsOpen] = useState<boolean>(() => {
    if (typeof propIsOpen === 'boolean') return propIsOpen;
    if (typeof forceOpen === 'boolean') return forceOpen;
    return false;
  });

  const isControlled = typeof propIsOpen === 'boolean';
  const isOpen = isControlled ? propIsOpen : internalIsOpen;

  const handleToggle = (open: boolean) => {
    if (!isControlled) {
      setInternalIsOpen(open);
    }
    onToggle?.(open);
  };

  const filteredSuite = useMemo(() => {
    return filterStatuses.length > 0 ||
      filterProjects.length > 0 ||
      filterTags.length > 0 ||
      filterFiles.length > 0 ||
      Boolean(fileSearchTerm?.trim())
      ? filterSuite(suite, filterStatuses, filterProjects, filterTags, filterFiles, fileSearchTerm)
      : suite;
  }, [suite, filterStatuses, filterProjects, filterTags, filterFiles, fileSearchTerm]);

  const { total, passed, flaky, failed, skipped, timedOut, interrupted, duration } = useMemo(
    () =>
      countCases(
        filteredSuite,
        filterStatuses,
        filterProjects,
        filterTags,
        filterFiles,
        fileSearchTerm
      ),
    [filteredSuite, filterStatuses, filterProjects, filterTags, filterFiles, fileSearchTerm]
  );
  const passRate = total > 0 ? Math.round(((passed + flaky) / total) * 100) : 100;

  return (
    <details
      open={isOpen}
      onToggle={(e) => handleToggle(e.currentTarget.open)}
      className="group overflow-hidden rounded-md bg-surface-100 shadow-sm ring-1 ring-black/5 transition-all duration-200 dark:ring-white/5"
    >
      <summary className="flex cursor-pointer items-center justify-between rounded-md p-4 transition-colors select-none group-open:rounded-b-none hover:bg-surface-50 dark:hover:bg-surface-200/30">
        <div className="flex gap-3">
          <svg
            className={`mt-1 size-4 text-text-body-mid transition-transform duration-200 ${
              isOpen ? 'rotate-90' : ''
            }`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <div>
            <h3 className="text-sm font-bold text-text-ink dark:text-text-on-primary">
              {suite.title}
            </h3>
            <div className="mt-0.5 flex items-center gap-2">
              <span className="text-[11px] text-text-body-mid dark:text-text-muted">
                {total} tests
              </span>
              <span className="text-text-body-mid dark:text-text-muted">·</span>
              <span className="text-[11px] font-medium text-text-body-mid tabular-nums dark:text-text-muted">
                {formatDurationVerbose(duration)}
              </span>
              <span className="text-text-body-mid dark:text-text-muted">·</span>
              <span className="text-[11px] font-medium text-success-600 dark:text-success-500">
                {passRate}% pass rate
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {skipped > 0 && (
            <span className="inline-flex items-center rounded-full bg-slate-200/80 px-2.5 py-1 text-xs font-semibold text-slate-800 ring-1 ring-slate-300 dark:bg-slate-700/60 dark:text-slate-200 dark:ring-slate-600">
              {skipped} skipped
            </span>
          )}
          {interrupted > 0 && (
            <span className="inline-flex items-center rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800 ring-1 ring-orange-600/20 dark:bg-orange-500/20 dark:text-orange-300 dark:ring-1 dark:ring-orange-500/40">
              {interrupted} interrupted
            </span>
          )}
          {timedOut > 0 && (
            <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 ring-1 ring-rose-900/20 dark:bg-rose-500/20 dark:text-rose-300 dark:ring-1 dark:ring-rose-500/40">
              {timedOut} timed out
            </span>
          )}
          {failed > 0 && (
            <span className="inline-flex items-center rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/20 dark:text-red-400 dark:ring-1 dark:ring-red-500/40">
              {failed} failed
            </span>
          )}
          {flaky > 0 && (
            <span className="inline-flex items-center rounded-full bg-warning-50 px-3 py-1 text-xs font-semibold text-warning-600 ring-1 ring-warning-500/20 dark:bg-warning-500/20 dark:text-warning-500">
              {flaky} flaky
            </span>
          )}
          {passed > 0 && (
            <span className="hidden items-center rounded-full bg-success-50 px-3 py-1 text-xs font-semibold text-success-600 ring-1 ring-success-500/20 sm:inline-flex dark:bg-success-500/20 dark:text-success-500">
              {passed} passed
            </span>
          )}
        </div>
      </summary>

      <div className="divide-y divide-border-default px-4 pb-4 dark:divide-border-default">
        {filteredSuite.cases.length > 0 && (
          <div className="space-y-2 py-2">
            {filteredSuite.cases.map((testCase) => (
              <TestCaseCard
                key={`${testCase.project}-${testCase.fileName}-${testCase.title}`}
                testCase={testCase}
              />
            ))}
          </div>
        )}

        {filteredSuite.subSuites && filteredSuite.subSuites.length > 0 && (
          <div className="pt-3">
            <p className="mb-2 text-[11px] font-bold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
              Nested Suites
            </p>
            <div className="ml-3 space-y-3 border-l-2 border-accent-blue/30 pl-4 dark:border-accent-blue/40">
              {filteredSuite.subSuites.map((sub) => (
                <TestSuiteNode
                  key={sub.title}
                  suite={sub}
                  filterStatuses={filterStatuses}
                  filterProjects={filterProjects}
                  filterTags={filterTags}
                  filterFiles={filterFiles}
                  fileSearchTerm={fileSearchTerm}
                  forceOpen={forceOpen}
                  expandKey={expandKey}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
