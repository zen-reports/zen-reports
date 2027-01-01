import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CoverageReportPayload } from '@zen-reports/zen-core';
import {
  formatCliReport,
  formatMarkdownReport,
  formatUncoveredLines,
  generateCoverageReports,
  mergeCoverageReports,
} from '../src/index.js';

const tempDirs: string[] = [];

/**
 * Creates a tracked temporary directory cleaned up after all tests.
 *
 * @param prefix - Directory name prefix.
 * @returns Absolute temporary directory path.
 */
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('mergeCoverageReports', () => {
  it('sums lineHits per filePath and recomputes summary metrics', () => {
    const unitReport: CoverageReportPayload = {
      schemaVersion: 1,
      runner: 'vitest',
      generatedAt: '2027-01-01T00:00:00.000Z',
      summary: {
        linesTotal: 4,
        linesCovered: 2,
        linesPct: 50,
        statementsTotal: 4,
        statementsCovered: 2,
        statementsPct: 50,
      },
      files: [
        {
          filePath: 'src/a.ts',
          summary: {
            linesTotal: 4,
            linesCovered: 2,
            linesPct: 50,
            statementsTotal: 4,
            statementsCovered: 2,
            statementsPct: 50,
          },
          lineHits: { '1': 1, '2': 1, '3': 0, '4': 0 },
        },
      ],
    };

    const e2eReport: CoverageReportPayload = {
      schemaVersion: 1,
      runner: 'playwright',
      generatedAt: '2027-01-01T00:01:00.000Z',
      summary: {
        linesTotal: 5,
        linesCovered: 3,
        linesPct: 60,
        statementsTotal: 5,
        statementsCovered: 3,
        statementsPct: 60,
      },
      files: [
        {
          filePath: './src\\a.ts',
          summary: {
            linesTotal: 4,
            linesCovered: 2,
            linesPct: 50,
            statementsTotal: 4,
            statementsCovered: 2,
            statementsPct: 50,
          },
          lineHits: { '1': 2, '2': 0, '3': 1, '4': 0 },
        },
        {
          filePath: 'src/b.ts',
          summary: {
            linesTotal: 1,
            linesCovered: 1,
            linesPct: 100,
            statementsTotal: 1,
            statementsCovered: 1,
            statementsPct: 100,
          },
          lineHits: { '1': 5 },
        },
      ],
    };

    const merged = mergeCoverageReports([unitReport, e2eReport], {
      thresholds: { lines: 80 },
      generatedAt: '2027-01-01T00:02:00.000Z',
    });

    expect(merged.runner).toBe('merged');
    expect(merged.files).toHaveLength(2);
    expect(merged.files[0].filePath).toBe('src/a.ts');
    expect(merged.files[0].lineHits).toEqual({ '1': 3, '2': 1, '3': 1, '4': 0 });
    expect(merged.files[0].summary.linesCovered).toBe(3);
    expect(merged.files[0].summary.linesPct).toBe(75);
    expect(merged.summary.linesTotal).toBe(5);
    expect(merged.summary.linesCovered).toBe(4);
    expect(merged.summary.linesPct).toBe(80);
    expect(merged.thresholdPassed).toBe(true);
  });
});

describe('coverage formatters', () => {
  const sampleReport: CoverageReportPayload = {
    schemaVersion: 1,
    runner: 'vitest',
    generatedAt: '2027-01-01T00:00:00.000Z',
    summary: {
      linesTotal: 4,
      linesCovered: 2,
      linesPct: 50,
      statementsTotal: 4,
      statementsCovered: 2,
      statementsPct: 50,
    },
    thresholds: { lines: 80 },
    thresholdPassed: false,
    files: [
      {
        filePath: 'src/foo.ts',
        summary: {
          linesTotal: 4,
          linesCovered: 2,
          linesPct: 50,
          statementsTotal: 4,
          statementsCovered: 2,
          statementsPct: 50,
        },
        lineHits: { '1': 1, '2': 0, '3': 0, '5': 2 },
      },
    ],
  };

  it('compacts uncovered line numbers into ranges', () => {
    expect(formatUncoveredLines({ '1': 1, '2': 0, '3': 0, '4': 0, '7': 0 })).toBe('2-4, 7');
  });

  it('formats CLI table and reports threshold status', () => {
    const cli = formatCliReport(sampleReport, {
      name: 'Unit Coverage',
      useColor: false,
      failOnThreshold: false,
    });
    expect(cli.thresholdPassed).toBe(false);
    expect(cli.output).toContain('Unit Coverage');
    expect(cli.output).toContain('All files');
    expect(cli.output).toContain('src/foo.ts');
    expect(cli.output).toContain('50.00%');
    expect(cli.output).toContain('2-3');
    expect(cli.output).toContain('Coverage thresholds FAILED.');
  });

  it('formats Markdown table with file breakdown and threshold badge', () => {
    const md = formatMarkdownReport(sampleReport, 'PR Coverage');
    expect(md).toContain('## PR Coverage');
    expect(md).toContain('| `src/foo.ts` | 50.00% | 2/4 | 50.00% | 2-3 |');
    expect(md).toContain('❌ **Thresholds:** Failed');
  });

  it('writes json, markdown, and self-contained html reports to disk', () => {
    const rootDir = makeTempDir('zen-fmt-root-');
    const outDir = path.join(rootDir, 'cov-out');
    fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(rootDir, 'src/foo.ts'),
      'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n// end\nexport const d = 4;\n',
      'utf8'
    );

    const res = generateCoverageReports({
      report: sampleReport,
      formats: ['json', 'markdown', 'html'],
      outputDir: outDir,
      rootDir,
      name: 'Self Contained HTML',
      failOnThreshold: false,
    });

    expect(res.jsonPath).toBe(path.join(outDir, 'coverage-final.json'));
    expect(res.markdownPath).toBe(path.join(outDir, 'coverage-summary.md'));
    expect(res.htmlPath).toBe(path.join(outDir, 'index.html'));

    const writtenJson = JSON.parse(fs.readFileSync(res.jsonPath!, 'utf8')) as CoverageReportPayload;
    expect(writtenJson.summary.linesPct).toBe(50);

    const html = fs.readFileSync(res.htmlPath!, 'utf8');
    expect(html).toContain('<title>Self Contained HTML</title>');
    expect(html).toContain('zen-coverage-data');
    expect(html).toContain('src/foo.ts');
    expect(html).toContain('export const b = 2;');
  });

  it('never reads source files outside rootDir in HTML generation', () => {
    const parent = makeTempDir('zen-fmt-sec-');
    const rootDir = path.join(parent, 'app');
    const outDir = path.join(rootDir, 'cov');
    fs.mkdirSync(rootDir, { recursive: true });
    fs.writeFileSync(path.join(parent, 'secret.txt'), 'TOP_SECRET_VALUE', 'utf8');

    const traversalReport: CoverageReportPayload = {
      schemaVersion: 1,
      runner: 'vitest',
      generatedAt: '2027-01-01T00:00:00.000Z',
      summary: {
        linesTotal: 1,
        linesCovered: 1,
        linesPct: 100,
        statementsTotal: 1,
        statementsCovered: 1,
        statementsPct: 100,
      },
      files: [
        {
          filePath: '../secret.txt',
          summary: {
            linesTotal: 1,
            linesCovered: 1,
            linesPct: 100,
            statementsTotal: 1,
            statementsCovered: 1,
            statementsPct: 100,
          },
          lineHits: { '1': 1 },
        },
      ],
    };

    const res = generateCoverageReports({
      report: traversalReport,
      formats: ['html'],
      outputDir: outDir,
      rootDir,
      failOnThreshold: false,
    });

    const html = fs.readFileSync(res.htmlPath!, 'utf8');
    expect(html).not.toContain('TOP_SECRET_VALUE');
  });

  it('sets process.exitCode = 1 when thresholds fail even without cli format', () => {
    const outDir = makeTempDir('zen-fmt-thresh-');
    const prevExitCode = process.exitCode;
    process.exitCode = undefined;

    try {
      const res = generateCoverageReports({
        report: sampleReport,
        formats: ['json', 'html'],
        outputDir: outDir,
        failOnThreshold: true,
      });
      expect(res.thresholdPassed).toBe(false);
      expect(process.exitCode).toBe(1);

      process.exitCode = undefined;
      generateCoverageReports({
        report: sampleReport,
        formats: ['json'],
        outputDir: outDir,
        failOnThreshold: false,
      });
      expect(process.exitCode).toBeUndefined();
    } finally {
      process.exitCode = prevExitCode;
    }
  });
});
