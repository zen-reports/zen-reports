import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import type { ReportData } from '@zen-reports/zen-core';
import {
  driveReporter,
  findCase,
  makeResult,
  makeSuite,
  makeTestCase,
  mktemp,
  rm,
} from './harness';

test.describe('Report artifact snapshot (end-to-end)', () => {
  test('writes a complete, internally consistent set of report artifacts', async ({}, testInfo) => {
    const dir = mktemp(testInfo);
    try {
      const fileSuite = makeSuite('file', 'tests/snapshot.spec.ts', undefined, 'chromium');
      const passCase = makeTestCase({
        id: 'snap-case',
        title: 'snapshot case',
        parent: fileSuite,
        file: path.join(process.cwd(), 'tests/snapshot.spec.ts'),
      });

      const data: ReportData = await driveReporter({
        outputDir: dir,
        cases: [passCase],
        events: [
          {
            test: passCase,
            result: makeResult({
              status: 'passed',
              duration: 12,
              attachments: [
                {
                  name: 'payload',
                  contentType: 'application/json',
                  body: Buffer.from('{"k":"v"}'),
                },
              ],
            }),
          },
        ],
        configOptions: { singleSummaryFile: true },
      });

      // report.json is present and records the case with its attachment reference.
      const caseModel = findCase(data, 'snapshot case');
      expect(caseModel?.attachments?.[0]?.path).toBe('./attachments/snap-case_att0.json');

      // The copied attachment file exists on disk with the expected content.
      const attachmentPath = path.join(dir, 'attachments', 'snap-case_att0.json');
      expect(fs.existsSync(attachmentPath)).toBe(true);
      expect(fs.readFileSync(attachmentPath, 'utf8')).toBe('{"k":"v"}');

      // index.html embeds the report data.
      const indexPath = path.join(dir, 'index.html');
      expect(fs.existsSync(indexPath)).toBe(true);
      const html = fs.readFileSync(indexPath, 'utf8');
      expect(html).toContain('id="report-data"');
      expect(html).toContain('snapshot case');
      expect(html).toContain('payload');

      // summary.json is a valid pruned copy whose run name matches report.json.
      const summaryJsonPath = path.join(dir, 'summary.json');
      expect(fs.existsSync(summaryJsonPath)).toBe(true);
      const rawSummary = fs.readFileSync(summaryJsonPath, 'utf8');
      const summaryJson = JSON.parse(rawSummary) as ReportData;
      expect(summaryJson.testRun.testRunName).toBe(data.testRun.testRunName);
      expect(rawSummary).toContain('snapshot case');

      // summary.html is generated too.
      expect(fs.existsSync(path.join(dir, 'summary.html'))).toBe(true);

      // .zen-config.json records the resolved output directory and history mode.
      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.zen-config.json'), 'utf8'));
      expect(meta.outputDir).toBe(path.relative(process.cwd(), dir));
      // The harness forces history off, so the meta records the 'off' mode.
      expect(meta.history.mode).toBe('off');

      // History is disabled for this run, so no SQLite file is created.
      expect(fs.existsSync(path.join(dir, 'history.db'))).toBe(false);
    } finally {
      rm(dir);
    }
  });
});
