import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import type { ReportData } from '@zen-reports/zen-core';
import { generateHtmlReport } from '../src/lib/htmlReportGenerator';
import { mktemp, rm } from './harness';

/**
 * Builds a minimal valid ReportData payload for HTML generation.
 *
 * @returns A ReportData object with one suite and one passing case.
 */
function makeReportData(): ReportData {
  return {
    testRun: {
      summary: {
        total: 1,
        passed: 1,
        failed: 0,
        skipped: 0,
        timedOut: 0,
        startTime: '2024-01-01T00:00:00.000Z',
        endTime: '2024-01-01T00:00:05.000Z',
        duration: 5000,
        numberOfProjects: 1,
        workers: 1,
        gitBranch: 'main',
        gitCommit: 'abc123',
      },
      suites: [
        {
          title: 'tests/html.spec.ts',
          cases: [
            {
              title: 'my test',
              parent: 'tests/html.spec.ts',
              project: 'chromium',
              fileName: '/tests/html.spec.ts',
              status: 'passed',
              duration: 5000,
            },
          ],
        },
      ],
      testRunName: 'Test Run #1',
      runner: 'playwright',
    },
  };
}

test.describe('generateHtmlReport', () => {
  test('writes index.html with the injected report data script', async () => {
    const dir = mktemp();
    try {
      const reportData = makeReportData();
      await generateHtmlReport(dir, reportData, reportData.testRun.summary, {
        outputDir: dir,
        packageManager: 'npm',
        enableHistory: false,
        singleSummaryFile: false,
        openAutomatically: 'never',
      });

      const indexPath = path.join(dir, 'index.html');
      expect(fs.existsSync(indexPath)).toBe(true);
      const html = fs.readFileSync(indexPath, 'utf8');
      expect(html).toContain('id="report-data"');
      expect(html).toContain('my test');
      expect(html).toContain('Test Run #1');
    } finally {
      rm(dir);
    }
  });

  test('writes summary.json and summary.html when singleSummaryFile is enabled', async () => {
    const dir = mktemp();
    try {
      const reportData = makeReportData();
      await generateHtmlReport(dir, reportData, reportData.testRun.summary, {
        outputDir: dir,
        packageManager: 'npm',
        enableHistory: false,
        singleSummaryFile: true,
        openAutomatically: 'never',
      });

      const summaryJsonPath = path.join(dir, 'summary.json');
      const summaryHtmlPath = path.join(dir, 'summary.html');
      expect(fs.existsSync(summaryJsonPath)).toBe(true);
      expect(fs.existsSync(summaryHtmlPath)).toBe(true);
      const rawSummary = fs.readFileSync(summaryJsonPath, 'utf8');
      const summaryJson = JSON.parse(rawSummary) as ReportData;
      expect(summaryJson.testRun.testRunName).toBe('Test Run #1');
      expect(rawSummary).toContain('my test');
      expect(fs.readFileSync(summaryHtmlPath, 'utf8')).toContain('id="report-data"');
    } finally {
      rm(dir);
    }
  });

  test('does not write summary artifacts when singleSummaryFile is disabled', async () => {
    const dir = mktemp();
    try {
      const reportData = makeReportData();
      await generateHtmlReport(dir, reportData, reportData.testRun.summary, {
        outputDir: dir,
        packageManager: 'npm',
        enableHistory: false,
        singleSummaryFile: false,
        openAutomatically: 'never',
      });

      expect(fs.existsSync(path.join(dir, 'summary.json'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'summary.html'))).toBe(false);
    } finally {
      rm(dir);
    }
  });
});
