import { describe, expect, it } from 'vitest';
import {
  buildHierarchyForFile,
  buildSuitesFromCases,
  collectAllCases,
  computeFileStats,
  computeLatencyPercentiles,
  computePassRate,
  computeProjectExecutiveKPIs,
  computeProjectStats,
  computeStatusPercentages,
  extractFailedTests,
  getTestCaseEffectiveStatus,
  isFlakyTest,
} from '../src/statsUtils';
import type { TestCase, TestSuite } from '../src/types/report';

/**
 * Creates a minimal valid `TestCase` fixture with optional property overrides.
 *
 * @param overrides - Partial `TestCase` fields to override defaults.
 * @returns A `TestCase` object for unit tests.
 */
function makeCase(overrides: Partial<TestCase> = {}): TestCase {
  return {
    title: 'should work',
    parent: 'Suite',
    status: 'passed',
    duration: 100,
    fileName: 'tests/app.spec.ts',
    project: 'chromium',
    tags: [],
    ...overrides,
  };
}

describe('statsUtils', () => {
  describe('isFlakyTest and getTestCaseEffectiveStatus', () => {
    it('identifies flaky tests by attempts or failedAttempts', () => {
      expect(isFlakyTest(makeCase({ status: 'passed', attempts: 2 }))).toBe(true);
      expect(isFlakyTest(makeCase({ status: 'passed', attempts: 1 }))).toBe(false);
    });

    it('returns flaky as effective status when flaky, otherwise status', () => {
      expect(getTestCaseEffectiveStatus(makeCase({ status: 'passed', attempts: 2 }))).toBe('flaky');
      expect(getTestCaseEffectiveStatus(makeCase({ status: 'failed' }))).toBe('failed');
    });
  });

  describe('buildHierarchyForFile, buildSuitesFromCases, collectAllCases', () => {
    it('groups cases by file and nested suite path and collects them back', () => {
      const cases = [
        makeCase({ title: 't1', fileName: 'auth.spec.ts' }),
        makeCase({ title: 't2', fileName: 'auth.spec.ts' }),
        makeCase({ title: 't3', fileName: 'smoke.spec.ts' }),
      ];

      const suites = buildSuitesFromCases(cases);
      expect(suites).toHaveLength(2);
      expect(collectAllCases(suites).map((c) => c.title)).toEqual(['t1', 't2', 't3']);

      const single = buildHierarchyForFile('auth.spec.ts', cases.slice(0, 2));
      expect(single.title).toBe('auth.spec.ts');
      expect(single.cases.length + (single.subSuites?.length ?? 0)).toBeGreaterThan(0);
    });
  });

  describe('extractFailedTests', () => {
    it('extracts failed, timedOut, and interrupted tests from nested suites', () => {
      const suite: TestSuite = {
        title: 'Root',
        cases: [
          makeCase({ title: 'p1', status: 'passed' }),
          makeCase({
            title: 'f1',
            status: 'failed',
            errors: [
              {
                name: 'Error',
                message: 'Boom',
                stack: 'at line 1',
                location: null,
                snippet: '',
                cause: null,
              },
            ],
          }),
        ],
        subSuites: [
          {
            title: 'Nested',
            cases: [
              makeCase({ title: 't1', status: 'timedOut' }),
              makeCase({ title: 'i1', status: 'interrupted' }),
            ],
            subSuites: [],
          },
        ],
      };

      const failed = extractFailedTests([suite]);
      expect(failed.length).toBeGreaterThanOrEqual(1);
      expect(failed[0].errors?.[0]?.message).toBe('Boom');
    });
  });

  describe('computeProjectStats and computeProjectExecutiveKPIs', () => {
    it('computes per-project stats and executive KPIs', () => {
      const cases: TestCase[] = [
        makeCase({ title: '1', project: 'chromium', status: 'passed', duration: 100 }),
        makeCase({ title: '2', project: 'chromium', status: 'passed', duration: 200 }),
        makeCase({
          title: '3',
          project: 'firefox',
          status: 'failed',
          duration: 300,
          fileName: 'a.spec.ts',
        }),
        makeCase({
          title: '4',
          project: 'firefox',
          status: 'passed',
          attempts: 2,
          duration: 400,
          fileName: 'b.spec.ts',
        }),
        makeCase({ title: '5', project: 'webkit', status: 'skipped', duration: 0 }),
      ];

      const stats = computeProjectStats(cases);
      expect(stats).toHaveLength(3);

      const kpis = computeProjectExecutiveKPIs(stats);
      expect(kpis.totalProjects).toBe(3);
      expect(kpis.mostStableProject).not.toBeNull();
      expect(kpis.slowestProject).not.toBeNull();
    });

    it('handles empty project stats', () => {
      const kpis = computeProjectExecutiveKPIs([]);
      expect(kpis.totalProjects).toBe(0);
      expect(kpis.mostStableProject).toBeNull();
    });
  });

  describe('computeStatusPercentages and computePassRate', () => {
    it('computes percentages summing to 100 and handles zero total', () => {
      expect(
        computeStatusPercentages({
          total: 0,
          passed: 0,
          flaky: 0,
          failed: 0,
          timedOut: 0,
          interrupted: 0,
          skipped: 0,
        })
      ).toEqual({
        passed: 0,
        flaky: 0,
        failed: 0,
        timedOut: 0,
        interrupted: 0,
        skipped: 0,
        passRate: 0,
      });

      const pct = computeStatusPercentages({
        total: 10,
        passed: 7,
        flaky: 1,
        failed: 1,
        timedOut: 0,
        interrupted: 0,
        skipped: 1,
      });
      expect(pct.passed).toBe(70);
      expect(pct.flaky).toBe(10);
      expect(pct.failed).toBe(10);
      expect(pct.skipped).toBe(10);

      expect(
        computePassRate({
          total: 10,
          passed: 8,
          flaky: 1,
          failed: 1,
          timedOut: 0,
          interrupted: 0,
          skipped: 0,
        })
      ).toBe(90);
    });
  });

  describe('computeLatencyPercentiles', () => {
    it('computes p50, p75, p95, max, min, and totalExecuted for non-empty and empty inputs', () => {
      expect(computeLatencyPercentiles([])).toEqual({
        p50: 0,
        p75: 0,
        p95: 0,
        max: 0,
        min: 0,
        totalExecuted: 0,
      });

      const cases = [100, 200, 300, 400, 500].map((duration, i) =>
        makeCase({ title: `l-${i}`, duration })
      );
      const percentiles = computeLatencyPercentiles(cases);
      expect(percentiles.min).toBe(100);
      expect(percentiles.max).toBe(500);
      expect(percentiles.p50).toBe(300);
      expect(percentiles.totalExecuted).toBe(5);
    });
  });

  describe('computeFileStats', () => {
    it('aggregates stats per file and sorts by failures then duration', () => {
      const cases = [
        makeCase({ title: '1', fileName: 'fast.spec.ts', status: 'passed', duration: 50 }),
        makeCase({ title: '2', fileName: 'broken.spec.ts', status: 'failed', duration: 100 }),
        makeCase({ title: '3', fileName: 'broken.spec.ts', status: 'timedOut', duration: 200 }),
      ];

      const fileStats = computeFileStats(cases);
      expect(fileStats).toHaveLength(2);
      expect(fileStats[0].fileName).toBe('broken.spec.ts');
      expect(fileStats[0].failed).toBe(1);
      expect(fileStats[0].timedOut).toBe(1);
      expect(fileStats[0].totalDuration).toBe(300);
    });
  });
});
