import { useMemo } from 'react';
import type { TestSuite } from '@zen-reports/zen-core/browser';
import StatCard from '@/components/shared/StatCard';
import InfoTooltip from '@/components/shared/InfoTooltip';

import { formatDuration, truncateMiddlePath } from '@zen-reports/zen-core/browser';
import { collectAllCases, computeFileStats, type FileStats } from '@zen-reports/zen-core/browser';

export interface FileMetricsSectionProps {
  suites: TestSuite[];
  isMinimalReport?: boolean;
}

export default function FileMetricsSection({ suites, isMinimalReport }: FileMetricsSectionProps) {
  const allCases = useMemo(() => collectAllCases(suites), [suites]);
  const fileStats = useMemo(() => computeFileStats(allCases), [allCases]);

  const totalFiles = fileStats.length;
  const totalTests = allCases.length;

  const cleanFiles = fileStats.filter(
    (f) =>
      f.passed === f.total &&
      f.total > 0 &&
      f.failed === 0 &&
      f.timedOut === 0 &&
      f.interrupted === 0
  );
  const cleanFilesCount = cleanFiles.length;
  const cleanFilesPct = totalFiles > 0 ? Math.round((cleanFilesCount / totalFiles) * 100) : 0;

  const failingFiles = fileStats.filter((f) => f.failed > 0 || f.timedOut > 0 || f.interrupted > 0);
  const failingFilesCount = failingFiles.length;
  const failingFilesPct = totalFiles > 0 ? Math.round((failingFilesCount / totalFiles) * 100) : 0;

  // Sorted by total duration for bottlenecks
  const sortedByDuration = [...fileStats].sort((a, b) => b.totalDuration - a.totalDuration);
  const slowestFile = sortedByDuration[0];

  // Total execution time across all files
  const totalExecutionTime = fileStats.reduce((acc, f) => acc + f.totalDuration, 0);
  const avgFileDuration = totalFiles > 0 ? Math.round(totalExecutionTime / totalFiles) : 0;
  const avgTestsPerFile = totalFiles > 0 ? (totalTests / totalFiles).toFixed(1) : '0';

  // Highest Test Density File
  const sortedByTestCount = [...fileStats].sort((a, b) => b.total - a.total);
  const highestDensityFile = sortedByTestCount[0];

  // Failure Concentration (Hotspot)
  const totalFailures = fileStats.reduce(
    (acc, f) => acc + f.failed + f.timedOut + f.interrupted,
    0
  );

  let failureHotspot: { file: FileStats; failures: number; pct: number } | null = null;
  if (totalFailures > 0) {
    const worstFile = [...fileStats].sort(
      (a, b) => b.failed + b.timedOut + b.interrupted - (a.failed + a.timedOut + a.interrupted)
    )[0];
    const worstFailures = worstFile.failed + worstFile.timedOut + worstFile.interrupted;
    if (worstFailures > 0) {
      failureHotspot = {
        file: worstFile,
        failures: worstFailures,
        pct: Math.round((worstFailures / totalFailures) * 100),
      };
    }
  }

  // Count files with flaky tests (retries)
  const flakyFilesCount = fileStats.filter((f) => f.flakyCount > 0).length;
  const flakyFilesPct = totalFiles > 0 ? Math.round((flakyFilesCount / totalFiles) * 100) : 0;

  // Top 5 longest running files for bottleneck list
  const topBottlenecks = sortedByDuration.slice(0, 5);
  const maxDuration = slowestFile ? slowestFile.totalDuration : 1;

  const kpiCards = [
    {
      label: 'Total Spec Files',
      value: `${totalFiles}`,
      subtext: `${totalTests} total test cases`,
      description: 'Total number of spec files executed in this test run',
      badgeClass: 'bg-success-500/10 text-success-600 dark:bg-success-500/20 dark:text-success-400',
    },
    {
      label: 'Clean Spec Files',
      value: `${cleanFilesCount} (${cleanFilesPct}%)`,
      subtext: '100% test pass rate in file',
      description: 'Files where all test cases passed cleanly without errors',
      badgeClass:
        cleanFilesPct >= 80
          ? 'bg-success-500/10 text-success-600 dark:bg-success-500/20 dark:text-success-400'
          : 'bg-warning-500/10 text-warning-600 dark:bg-warning-500/20 dark:text-warning-400',
    },
    {
      label: 'Failing Spec Files',
      value: `${failingFilesCount}`,
      subtext:
        failingFilesCount > 0
          ? `${failingFilesPct}% of files have errors`
          : '0 files with failures',
      description: 'Count of spec files containing 1+ failed or timed-out test cases',
      badgeClass:
        failingFilesCount > 0
          ? 'bg-red-500/10 text-red-600 dark:bg-red-500/20 dark:text-red-400 font-semibold'
          : 'bg-success-500/10 text-success-600 dark:bg-success-500/20 dark:text-success-400',
    },
    {
      label: 'Files with Retries',
      value: `${flakyFilesCount}`,
      subtext:
        flakyFilesCount > 0
          ? `${flakyFilesPct}% of files required retries`
          : '0 files with retries',
      description:
        'Count of spec files containing tests that failed initial execution but passed after retries in this run',
      badgeClass:
        flakyFilesCount > 0
          ? 'bg-warning-500/10 text-warning-600 dark:bg-warning-500/20 dark:text-warning-400'
          : 'bg-success-500/10 text-success-600 dark:bg-success-500/20 dark:text-success-400',
    },
    {
      label: 'Failure Concentration',
      value: failureHotspot ? `${failureHotspot.pct}%` : '0%',
      subtext: failureHotspot
        ? truncateMiddlePath(failureHotspot.file.fileName)
        : 'No failure concentration',
      title: failureHotspot?.file.fileName,
      description: 'Highest percentage of overall suite failures originating from a single file',
      badgeClass: failureHotspot
        ? 'bg-red-500/10 text-red-600 dark:bg-red-500/20 dark:text-red-400 font-semibold'
        : 'bg-success-500/10 text-success-600 dark:bg-success-500/20 dark:text-success-400',
    },
  ];

  const distributionSubCards = [
    {
      title: 'Avg Tests per File',
      value: `${avgTestsPerFile}`,
      unit: 'tests/file',
      description:
        'Average number of test cases contained within each spec file (Total Tests ÷ Total Files)',
    },
    {
      title: 'Avg Spec Duration',
      value: formatDuration(avgFileDuration),
      unit: '',
      description:
        'Average execution duration per spec file (Total Cumulative Sequential Time ÷ Total Files)',
    },
    {
      title: 'Highest Test Density',
      value: highestDensityFile ? highestDensityFile.fileName : 'N/A',
      isFileName: true,
      subValue: highestDensityFile ? `${highestDensityFile.total} tests` : '',
      description: 'Spec file containing the largest number of individual test cases',
    },
    {
      title: 'Total Test Duration',
      value: formatDuration(totalExecutionTime),
      unit: '',
      description:
        'Sum of all individual test durations across all spec files (sequential test-execution time, excluding setup/teardown and worker overhead). Equals "Avg Spec Duration" when a single spec file ran.',
    },
  ];

  return (
    <div className="space-y-6">
      {/* 5 KPI Cards Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {kpiCards.map((card, index) => (
          <StatCard
            key={card.label}
            label={card.label}
            value={card.value}
            subtext={card.subtext}
            description={card.description}
            badgeClass={card.badgeClass}
            title={card.title}
            isFirst={index === 0}
            isLast={index === kpiCards.length - 1}
          />
        ))}
      </div>

      {/* Secondary Metrics & Bottlenecks Grid */}
      {!isMinimalReport && totalFiles > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Spec File Density & Distribution */}
          <div className="flex flex-col justify-between rounded-md border border-border-default bg-surface-50 p-4 shadow-xs">
            <div>
              <h3 className="mb-3 text-sm font-semibold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
                File Density & Distribution
              </h3>

              <div className="grid grid-cols-2 gap-3">
                {distributionSubCards.map((card, index) => {
                  const isRightCol = index % 2 === 1;

                  return (
                    <div
                      key={card.title}
                      className="flex flex-col justify-between rounded-md border border-border-default bg-surface-100 p-3 shadow-2xs dark:bg-surface-100"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-xs font-medium text-text-body-mid dark:text-text-muted">
                          {card.title}
                        </p>
                        <InfoTooltip text={card.description} isLast={isRightCol} />
                      </div>

                      <div className="mt-1.5">
                        {card.isFileName ? (
                          <div>
                            <p
                              className="truncate text-sm font-bold text-text-ink dark:text-text-on-primary"
                              title={card.value}
                            >
                              {card.value}
                            </p>
                            {card.subValue && (
                              <p className="mt-0.5 text-xs font-medium text-text-muted">
                                {card.subValue}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-lg font-bold text-text-ink dark:text-text-on-primary">
                            {card.value}{' '}
                            {card.unit && (
                              <span className="text-xs font-normal text-text-muted">
                                {card.unit}
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Top Bottleneck Spec Files */}
          <div className="flex flex-col justify-between rounded-md border border-border-default bg-surface-50 p-4 shadow-xs">
            <div>
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-semibold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
                    Longest Execution Spec Files
                  </h3>
                  <InfoTooltip text="Durations reflect cumulative sequential effort (total test runtime within the file), helping identify the heaviest execution bottlenecks regardless of worker allocation." />
                </div>
                <span className="font-mono text-xs text-text-muted">
                  {totalFiles < 5 ? `Top ${totalFiles} by Duration` : 'Top 5 by Duration'}
                </span>
              </div>

              <div className="space-y-2.5">
                {topBottlenecks.map((file) => {
                  const barPercentage =
                    maxDuration > 0 ? Math.round((file.totalDuration / maxDuration) * 100) : 0;
                  return (
                    <div key={file.fileName} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className="max-w-50 truncate font-medium text-text-ink sm:max-w-65 dark:text-text-on-primary"
                          title={file.fileName}
                        >
                          {file.fileName}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-mono text-[11px] text-text-muted">
                            {file.total} {file.total === 1 ? 'test' : 'tests'}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-text-ink dark:text-text-on-primary">
                            {formatDuration(file.totalDuration)}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-200">
                        <div
                          className="h-full rounded-full bg-accent-bamboo transition-all duration-300 dark:bg-success-500"
                          style={{ width: `${Math.max(barPercentage, 4)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
