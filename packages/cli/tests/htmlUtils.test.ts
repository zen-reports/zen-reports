import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { ReportData, TestSuite } from '@zen-reports/zen-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  pruneReportDataForSummary,
  pruneSuiteForSummary,
  updateReportHtmlFiles,
} from '../src/htmlUtils.js';

describe('htmlUtils', () => {
  const tempDirs: string[] = [];

  /**
   * Creates a temporary directory tracked for cleanup after each test.
   *
   * @returns Absolute path to the created temporary directory.
   */
  function createTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-html-utils-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('pruneSuiteForSummary strips granular fields and recurses into subSuites', () => {
    const suite: TestSuite = {
      title: 'Root Suite',
      cases: [
        {
          title: 'passing test',
          parent: 'Root Suite',
          project: 'chromium',
          fileName: 'a.spec.ts',
          status: 'passed',
          duration: 120,
          attempts: 1,
          steps: [
            {
              title: 'step 1',
              duration: 10,
              status: 'passed',
              annotations: [],
              attachments: [],
              error: null,
            },
          ],
          attachments: [{ name: 'trace', contentType: 'application/zip', path: 'trace.zip' }],
        },
        {
          title: 'flaky test',
          parent: 'Root Suite',
          project: 'firefox',
          fileName: 'b.spec.ts',
          status: 'passed',
          duration: 300,
          attempts: 2,
          failedAttempts: [
            {
              status: 'failed',
              duration: 150,
              error: {
                name: 'Error',
                message: 'boom',
                stack: 'stack',
                location: null,
                snippet: '',
                cause: null,
              },
            },
          ],
        },
      ],
      subSuites: [
        {
          title: 'Child Suite',
          cases: [
            {
              title: 'child test',
              parent: 'Child Suite',
              project: 'chromium',
              fileName: 'c.spec.ts',
              status: 'skipped',
              duration: 0,
              attempts: 1,
            },
          ],
        },
      ],
    };

    const pruned = pruneSuiteForSummary(suite);

    expect(pruned.title).toBe('Root Suite');
    expect(pruned.cases).toHaveLength(2);
    expect(pruned.cases[0]).not.toHaveProperty('steps');
    expect(pruned.cases[0]).not.toHaveProperty('attachments');
    expect(pruned.cases[0]).not.toHaveProperty('logs');
    expect(pruned.cases[0]).not.toHaveProperty('failedAttempts');
    expect(pruned.cases[1].failedAttempts).toEqual([
      { status: 'failed', duration: 150, error: null },
    ]);
    expect(pruned.subSuites).toHaveLength(1);
    expect(pruned.subSuites?.[0].title).toBe('Child Suite');
    expect(pruned.subSuites?.[0].cases[0].title).toBe('child test');
  });

  /**
   * Creates a minimal ReportData payload for testing.
   *
   * @param testRunName - Name of the test run.
   * @param suites - Suites to include in the report.
   * @returns ReportData object.
   */
  function createReportData(testRunName: string, suites: TestSuite[] = []): ReportData {
    return {
      testRun: {
        testRunName,
        projectName: 'Zen',
        summary: {
          total: suites.length,
          passed: suites.length,
          failed: 0,
          skipped: 0,
          flaky: 0,
          timedOut: 0,
          interrupted: 0,
          numberOfProjects: 1,
          duration: 50,
          startTime: '2026-01-01T00:00:00.000Z',
          endTime: '2026-01-01T00:00:01.000Z',
        },
        suites,
      },
    };
  }

  it('pruneReportDataForSummary preserves metadata and prunes suites', () => {
    const reportData = createReportData('Run 1', [
      {
        title: 'Suite A',
        cases: [
          {
            title: 'test A',
            parent: 'Suite A',
            project: 'default',
            fileName: 'a.spec.ts',
            status: 'passed',
            duration: 100,
            attempts: 1,
            steps: [
              {
                title: 'hidden',
                duration: 5,
                status: 'passed',
                annotations: [],
                attachments: [],
                error: null,
              },
            ],
          },
        ],
      },
    ]);

    const pruned = pruneReportDataForSummary(reportData);
    expect(pruned.testRun.testRunName).toBe('Run 1');
    expect(pruned.testRun.suites[0].cases[0]).not.toHaveProperty('steps');
  });

  it('updateReportHtmlFiles updates index.html, report.json, summary.json, and summary.html', () => {
    const outputDir = createTempDir();
    fs.writeFileSync(
      path.join(outputDir, 'index.html'),
      '<html><head><script id="report-data" type="application/json">{}</script><script id="history-data" type="application/json">{}</script></head><body></body></html>',
      'utf8'
    );
    fs.writeFileSync(path.join(outputDir, 'report.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(outputDir, 'summary.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(outputDir, 'summary.html'), '<html><head></head></html>', 'utf8');

    const reportData = createReportData('Run <script>', [
      {
        title: 'Suite',
        cases: [
          {
            title: 'case 1',
            parent: 'Suite',
            project: 'default',
            fileName: 'a.spec.ts',
            status: 'passed',
            duration: 50,
            attempts: 1,
            steps: [
              {
                title: 'step',
                duration: 10,
                status: 'passed',
                annotations: [],
                attachments: [],
                error: null,
              },
            ],
          },
        ],
      },
    ]);

    const ok = updateReportHtmlFiles(outputDir, reportData);
    expect(ok).toBe(true);

    const updatedIndex = fs.readFileSync(path.join(outputDir, 'index.html'), 'utf8');
    expect(updatedIndex).toContain('<script id="report-data" type="application/json">');
    expect(updatedIndex).toContain('\\u003cscript>');
    expect(updatedIndex).not.toContain('<script id="history-data"');

    const updatedReportJson = JSON.parse(
      fs.readFileSync(path.join(outputDir, 'report.json'), 'utf8')
    ) as ReportData;
    expect(updatedReportJson.testRun.suites[0].cases[0].steps).toHaveLength(1);

    const updatedSummaryJson = JSON.parse(
      fs.readFileSync(path.join(outputDir, 'summary.json'), 'utf8')
    ) as ReportData;
    expect(updatedSummaryJson.testRun.suites[0].cases[0]).not.toHaveProperty('steps');

    const updatedSummaryHtml = fs.readFileSync(path.join(outputDir, 'summary.html'), 'utf8');
    expect(updatedSummaryHtml).toContain('window.__ZEN_SUMMARY_ONLY__ = true;');
  });

  it('updateReportHtmlFiles returns false when no template or index.html exists', () => {
    const dir = createTempDir();
    const emptyDir = path.join(dir, 'empty');
    fs.mkdirSync(emptyDir);

    const reportData = createReportData('Run 1');

    expect(updateReportHtmlFiles(emptyDir, reportData)).toBe(false);
  });
});
