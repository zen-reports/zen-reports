/**
 * Attachment fixture tests for the Zen Vitest reporter.
 *
 * Vitest port of the scenario matrix in
 * `packages/reporter-playwright/tests/attachments.spec.ts`: file-based
 * artifacts, inline text formats for syntax highlighting, archive and binary
 * file types, plus Vitest-specific behavior (base64 string bodies by
 * default, `bodyEncoding: 'utf-8'` for raw text, name synthesis from the
 * artifact type, and graceful degradation when the `artifacts` getter is
 * absent on older Vitest versions).
 *
 * These are passing unit tests: they drive the reporter's Vitest hooks with
 * mock test cases and assert on the report data embedded into the
 * generated `index.html`.
 */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReportData } from '@zen-reports/zen-core';
import {
  ZenVitestReporter,
  type VitestArtifact,
  type VitestTestCase,
} from '../src/lib/reporter.ts';

/**
 * Builds a failed VitestTestCase mock carrying the given recorded artifacts.
 *
 * @param name - Test case name.
 * @param artifacts - Artifacts recorded via `recordArtifact`, or undefined to
 * simulate an older Vitest version without the `artifacts` getter.
 * @returns A VitestTestCase-compatible mock object.
 */
function makeArtifactCase(name: string, artifacts: VitestArtifact[] | undefined): VitestTestCase {
  return {
    name,
    fullName: name,
    module: { moduleId: 'tests/attachments.test.ts' },
    project: { name: 'vitest' },
    artifacts: artifacts ? () => artifacts : undefined,
    diagnostic: () => ({ duration: 0, retryCount: 0 }),
    result: () => ({ state: 'failed', errors: [] }),
  };
}

/**
 * Drives a reporter instance through its Vitest hooks for a single test case
 * and returns the report data parsed from the generated `index.html`.
 *
 * @param outputDir - Output directory for the generated report.
 * @param testCase - The mock test case to feed through `onTestCaseResult`.
 * @returns The parsed ReportData.
 */
async function driveReporter(outputDir: string, testCase: VitestTestCase): Promise<ReportData> {
  const reporter = new ZenVitestReporter({ outputDir, enableHistory: false });
  reporter.onInit();
  reporter.onTestCaseResult(testCase);
  reporter.onTestModuleEnd({ moduleId: testCase.module?.moduleId ?? 'unknown' });
  await reporter.onTestRunEnd();

  const html = readFileSync(path.join(outputDir, 'index.html'), 'utf8');
  const match = html.match(
    /<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!match) {
    throw new Error('report-data script should be embedded in index.html');
  }
  return JSON.parse(match[1] as string) as ReportData;
}

let outputDir: string;

beforeAll(() => {
  const tmpBase = path.join(process.cwd(), 'test-results');
  mkdirSync(tmpBase, { recursive: true });
  outputDir = mkdtempSync(path.join(tmpBase, 'zen-reporter-vitest-'));
});

afterAll(() => {
  rmSync(outputDir, { recursive: true, force: true });
});

describe('ZenVitestReporter artifact attachments', { tags: ['attachment'] }, () => {
  it('attaches file-based artifacts (screenshot and text file)', async () => {
    const srcDir = path.join(outputDir, 'vitest-attachments');
    mkdirSync(srcDir, { recursive: true });
    const shot = path.join(srcDir, 'failure.png');
    writeFileSync(shot, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const context = path.join(srcDir, 'error-context.txt');
    writeFileSync(context, 'error context line\n');

    const data = await driveReporter(
      outputDir,
      makeArtifactCase('with file attachments', [
        {
          type: 'internal:screenshot',
          attachments: [{ contentType: 'image/png', path: shot }],
        },
        {
          type: 'internal:context',
          attachments: [{ contentType: 'text/plain', path: context }],
        },
      ])
    );
    const att = data.testRun.suites[0].cases[0].attachments;
    expect(att).toHaveLength(2);
    expect(att?.[0]?.name).toBe('failure.png');
    expect(att?.[0]?.path).toBe('./attachments/case-1_att0_failure.png');
    expect(att?.[0]?.body).toBeNull();
    expect(readFileSync(path.join(outputDir, 'attachments', 'case-1_att0_failure.png'))).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );
    expect(att?.[1]?.name).toBe('error-context.txt');
    expect(att?.[1]?.path).toBe('./attachments/case-1_att1_error-context.txt');
    expect(att?.[1]?.body).toBe('error context line\n');
  });

  it('attaches inline text formats supported for syntax highlighting', async () => {
    const sampleJson = JSON.stringify(
      {
        reporter: 'zen-reporter',
        version: '0.14.2',
        features: { syntaxHighlighting: true },
      },
      null,
      2
    );
    const sampleMarkdown = [
      '# Zen Reporter Test Run',
      '',
      '> Automated execution context generated during test run.',
      '',
      '## Highlights',
      '- **Language detection**: Automatic from file extension or MIME type',
      '',
      '```typescript',
      'const isReady = true;',
      '```',
    ].join('\n');
    const sampleTypeScript = [
      "import { test, expect } from 'vitest';",
      '',
      'interface UserSession {',
      '  id: string;',
      '  authenticated: boolean;',
      '}',
    ].join('\n');
    const sampleJavaScript = [
      '// Sample client script',
      'function calculateSummary(items) {',
      '  const total = items.length;',
      '  return { total };',
      '}',
    ].join('\n');
    const sampleLog = [
      '[INFO] 2026-10-16 00:28:00 Initializing application context',
      '[INFO] 2026-10-16 00:28:01 Service endpoints registered successfully',
    ].join('\n');

    const data = await driveReporter(
      outputDir,
      makeArtifactCase('with inline text attachments', [
        {
          type: 'config-sample.json',
          attachments: [
            { contentType: 'application/json', body: sampleJson, bodyEncoding: 'utf-8' },
          ],
        },
        {
          type: 'execution-notes.md',
          attachments: [
            { contentType: 'text/markdown', body: sampleMarkdown, bodyEncoding: 'utf-8' },
          ],
        },
        {
          type: 'helper-snippet.ts',
          attachments: [
            { contentType: 'text/plain', body: sampleTypeScript, bodyEncoding: 'utf-8' },
          ],
        },
        {
          type: 'utility.js',
          attachments: [
            { contentType: 'text/javascript', body: sampleJavaScript, bodyEncoding: 'utf-8' },
          ],
        },
        {
          type: 'application.log',
          attachments: [{ contentType: 'text/plain', body: sampleLog, bodyEncoding: 'utf-8' }],
        },
      ])
    );
    const att = data.testRun.suites[0].cases[0].attachments;
    expect(att).toHaveLength(5);
    expect(att?.[0]?.name).toBe('config-sample.json');
    expect(att?.[0]?.path).toBe('./attachments/case-1_att0.json');
    expect(att?.[0]?.body).toBe(sampleJson);
    expect(att?.[1]?.name).toBe('execution-notes.md');
    expect(att?.[1]?.path).toBe('./attachments/case-1_att1.md');
    expect(att?.[1]?.body).toBe(sampleMarkdown);
    expect(att?.[2]?.name).toBe('helper-snippet.ts');
    expect(att?.[2]?.path).toBe('./attachments/case-1_att2.ts');
    expect(att?.[3]?.name).toBe('utility.js');
    expect(att?.[3]?.path).toBe('./attachments/case-1_att3.js');
    expect(att?.[3]?.body).toBe(sampleJavaScript);
    expect(att?.[4]?.name).toBe('application.log');
    expect(att?.[4]?.path).toBe('./attachments/case-1_att4.log');
    expect(att?.[4]?.body).toBe(sampleLog);
    expect(readFileSync(path.join(outputDir, 'attachments', 'case-1_att0.json'), 'utf8')).toBe(
      sampleJson
    );
  });

  it('attaches archive and binary file types', async () => {
    const dummyZip = Uint8Array.from([
      0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]);
    const dummyGzip = Uint8Array.from([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03]);
    const genericBinary = Uint8Array.from([0x00, 0x01, 0x02, 0x03, 0xff, 0xfe, 0xfd, 0xfc]);
    const datFile = Uint8Array.from([0xaa, 0xbb, 0xcc, 0xdd]);

    const data = await driveReporter(
      outputDir,
      makeArtifactCase('with archive and binary attachments', [
        {
          type: 'test-artifacts.zip',
          attachments: [{ contentType: 'application/zip', body: dummyZip }],
        },
        {
          type: 'backup-archive.tar.gz',
          attachments: [{ contentType: 'application/gzip', body: dummyGzip }],
        },
        {
          type: 'firmware-dump.bin',
          attachments: [{ contentType: 'application/octet-stream', body: genericBinary }],
        },
        {
          type: 'sensor-telemetry.dat',
          attachments: [{ contentType: 'application/octet-stream', body: datFile }],
        },
      ])
    );
    const att = data.testRun.suites[0].cases[0].attachments;
    expect(att).toHaveLength(4);
    expect(att?.[0]?.name).toBe('test-artifacts.zip');
    expect(att?.[0]?.path).toBe('./attachments/case-1_att0.zip');
    expect(att?.[0]?.body).toBe(Buffer.from(dummyZip).toString('base64'));
    expect(att?.[1]?.name).toBe('backup-archive.tar.gz');
    expect(att?.[1]?.path).toBe('./attachments/case-1_att1.gz');
    expect(att?.[2]?.name).toBe('firmware-dump.bin');
    expect(att?.[2]?.path).toBe('./attachments/case-1_att2.bin');
    expect(att?.[3]?.name).toBe('sensor-telemetry.dat');
    expect(att?.[3]?.path).toBe('./attachments/case-1_att3.dat');
    expect(readFileSync(path.join(outputDir, 'attachments', 'case-1_att0.zip'))).toEqual(
      Buffer.from(dummyZip)
    );
    expect(readFileSync(path.join(outputDir, 'attachments', 'case-1_att1.gz'))).toEqual(
      Buffer.from(dummyGzip)
    );
  });

  it('falls back to application/octet-stream when contentType is missing', async () => {
    const encoded = Buffer.from('raw-bytes').toString('base64');
    const data = await driveReporter(
      outputDir,
      makeArtifactCase('with unknown content type', [
        { type: 'blob-data', attachments: [{ body: encoded }] },
      ])
    );
    const att = data.testRun.suites[0].cases[0].attachments;
    expect(att).toHaveLength(1);
    expect(att?.[0]?.name).toBe('blob-data');
    expect(att?.[0]?.contentType).toBe('application/octet-stream');
    expect(att?.[0]?.path).toBe('./attachments/case-1_att0.bin');
    expect(att?.[0]?.body).toBe(encoded);
  });

  it('maps base64 artifact bodies into the shared attachments directory', async () => {
    const text = 'screenshot payload';
    const encoded = Buffer.from(text, 'utf8').toString('base64');
    const data = await driveReporter(
      outputDir,
      makeArtifactCase('with screenshot', [
        {
          type: 'internal:screenshot',
          attachments: [{ contentType: 'image/png', body: encoded }],
        },
      ])
    );
    const att = data.testRun.suites[0].cases[0].attachments;
    expect(att).toHaveLength(1);
    expect(att?.[0]?.name).toBe('internal:screenshot');
    expect(att?.[0]?.contentType).toBe('image/png');
    expect(att?.[0]?.path).toBe('./attachments/case-1_att0.png');
    expect(att?.[0]?.body).toBe(encoded);
    expect(readFileSync(path.join(outputDir, 'attachments', 'case-1_att0.png'))).toEqual(
      Buffer.from(text, 'utf8')
    );
  });

  it('keeps attachments empty when the artifacts getter is absent (older Vitest)', async () => {
    const data = await driveReporter(outputDir, makeArtifactCase('no artifacts getter', undefined));
    const att = data.testRun.suites[0].cases[0].attachments;
    expect(att).toEqual([]);
  });
});
