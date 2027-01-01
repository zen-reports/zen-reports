/* cspell:ignore CAAC KAAK AACL GAAG AACA */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  collectV8Coverage,
  decodeSourceMapMappings,
  decodeVlq,
  extractSourceMappingUrl,
  findNonExecutableLines,
  flattenV8Ranges,
} from '../src/index.js';
import type { RawSourceMap, V8ScriptCoverage } from '../src/types.js';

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

describe('VLQ & source map helpers', () => {
  it('decodes Base64 VLQ values accurately', () => {
    expect(decodeVlq('AAAA')).toEqual([0, 0, 0, 0]);
    expect(decodeVlq('CAAC')).toEqual([1, 0, 0, 1]);
    expect(decodeVlq('D')).toEqual([-1]);
    expect(decodeVlq('gB')).toEqual([16]);
  });

  it('decodes v3 source map mappings across lines with stateful deltas', () => {
    const decoded = decodeSourceMapMappings('AAAA,KAAK;AACL,GAAG');
    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toEqual([
      { genCol: 0, sourceIndex: 0, origLine: 0, origCol: 0 },
      { genCol: 5, sourceIndex: 0, origLine: 0, origCol: 5 },
    ]);
    expect(decoded[1]).toEqual([
      { genCol: 0, sourceIndex: 0, origLine: 1, origCol: 0 },
      { genCol: 3, sourceIndex: 0, origLine: 1, origCol: 3 },
    ]);
  });

  it('extracts trailing sourceMappingURL directives', () => {
    expect(extractSourceMappingUrl('const x = 1;\n//# sourceMappingURL=app.js.map\n')).toBe(
      'app.js.map'
    );
    expect(extractSourceMappingUrl('const x = 1;')).toBeNull();
  });

  it('closes multi-line TypeScript interface blocks before tracking subsequent code lines', () => {
    const src = [
      'export interface Props {',
      '  a: number;',
      '}',
      'export function run() {',
      '  return 1;',
      '}',
    ].join('\n');
    const skipped = findNonExecutableLines(src, true);
    expect(skipped.has(1)).toBe(true);
    expect(skipped.has(2)).toBe(true);
    expect(skipped.has(3)).toBe(true);
    expect(skipped.has(4)).toBe(false);
    expect(skipped.has(5)).toBe(false);
    expect(skipped.has(6)).toBe(true);
  });
});

describe('flattenV8Ranges', () => {
  it('flattens nested V8 function and block ranges with innermost precedence', () => {
    const intervals = flattenV8Ranges(
      [
        {
          functionName: '',
          isBlockCoverage: true,
          ranges: [{ startOffset: 0, endOffset: 100, count: 1 }],
        },
        {
          functionName: 'fn',
          isBlockCoverage: true,
          ranges: [
            { startOffset: 10, endOffset: 80, count: 4 },
            { startOffset: 30, endOffset: 50, count: 0 },
          ],
        },
      ],
      100
    );

    expect(intervals).toEqual([
      { start: 0, end: 10, count: 1 },
      { start: 10, end: 30, count: 4 },
      { start: 30, end: 50, count: 0 },
      { start: 50, end: 80, count: 4 },
      { start: 80, end: 100, count: 1 },
    ]);
  });

  it('applies wrapperLength / startOffset shift', () => {
    const intervals = flattenV8Ranges(
      [
        {
          functionName: 'fn',
          isBlockCoverage: true,
          ranges: [{ startOffset: 25, endOffset: 45, count: 2 }],
        },
      ],
      30,
      20
    );
    expect(intervals).toEqual([{ start: 5, end: 25, count: 2 }]);
  });
});

describe('collectV8Coverage', () => {
  it('maps direct JS V8 coverage into lineHits, summary, and threshold status', async () => {
    const rootDir = makeTempDir('zen-cov-direct-');
    const srcDir = path.join(rootDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });

    const code = [
      '// comment line',
      'export function add(a, b) {',
      '  return a + b;',
      '}',
      'export function sub(a, b) {',
      '  return a - b;',
      '}',
    ].join('\n');
    const filePath = path.join(srcDir, 'calc.js');
    fs.writeFileSync(filePath, code, 'utf8');

    const addStart = code.indexOf('function add');
    const addEnd = code.indexOf('}', addStart) + 1;
    const subStart = code.indexOf('function sub');
    const subEnd = code.indexOf('}', subStart) + 1;

    const entry: V8ScriptCoverage = {
      url: pathToFileURL(filePath).href,
      source: code,
      functions: [
        {
          functionName: '',
          isBlockCoverage: true,
          ranges: [{ startOffset: 0, endOffset: code.length, count: 1 }],
        },
        {
          functionName: 'add',
          isBlockCoverage: true,
          ranges: [{ startOffset: addStart, endOffset: addEnd, count: 3 }],
        },
        {
          functionName: 'sub',
          isBlockCoverage: false,
          ranges: [{ startOffset: subStart, endOffset: subEnd, count: 0 }],
        },
      ],
    };

    const report = await collectV8Coverage({
      entries: [entry],
      runner: 'node',
      rootDir,
      include: ['src/**'],
      thresholds: { lines: 80 },
      generatedAt: '2027-01-01T00:00:00.000Z',
    });

    expect(report.schemaVersion).toBe(1);
    expect(report.runner).toBe('node');
    expect(report.generatedAt).toBe('2027-01-01T00:00:00.000Z');
    expect(report.thresholdPassed).toBe(false);
    expect(report.files).toHaveLength(1);
    expect(report.files[0].filePath).toBe('src/calc.js');
    expect(report.files[0].lineHits).toEqual({
      '2': 3,
      '3': 3,
      '5': 0,
      '6': 0,
    });
    expect(report.summary.linesTotal).toBe(4);
    expect(report.summary.linesCovered).toBe(2);
    expect(report.summary.linesPct).toBe(50);
  });

  it('decodes inline base64 source maps and maps back to original TS file lines', async () => {
    const rootDir = makeTempDir('zen-cov-sm-');
    const srcDir = path.join(rootDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });

    const tsSource = [
      'interface Pair { a: number; b: number; }',
      'export function sum(p: Pair): number {',
      '  return p.a + p.b;',
      '}',
      'export function unused(): number {',
      '  return 0;',
      '}',
    ].join('\n');
    fs.writeFileSync(path.join(srcDir, 'math.ts'), tsSource, 'utf8');

    // Generated JS has lines 0..4 corresponding to TS lines 1..5 (0-based)
    const jsBody = [
      'export function sum(p) {',
      '  return p.a + p.b;',
      '}',
      'export function unused() {',
      '  return 0;',
      '}',
    ].join('\n');

    // Each line maps 1:1 from genLine i -> origLine i+1
    const sourceMap: RawSourceMap = {
      version: 3,
      sources: ['src/math.ts'],
      sourcesContent: [tsSource],
      mappings: 'AACA;AACA;AACA;AACA;AACA;AACA',
    };
    const b64 = Buffer.from(JSON.stringify(sourceMap), 'utf8').toString('base64');
    const jsWithMap = `${jsBody}\n//# sourceMappingURL=data:application/json;base64,${b64}`;

    const sumStart = jsWithMap.indexOf('function sum');
    const sumEnd = jsWithMap.indexOf('}', sumStart) + 1;
    const unusedStart = jsWithMap.indexOf('function unused');
    const unusedEnd = jsWithMap.indexOf('}', unusedStart) + 1;

    const report = await collectV8Coverage({
      entries: [
        {
          url: 'http://127.0.0.1:4499/src/math.ts',
          source: jsWithMap,
          functions: [
            {
              functionName: '',
              isBlockCoverage: true,
              ranges: [{ startOffset: 0, endOffset: jsBody.length, count: 1 }],
            },
            {
              functionName: 'sum',
              isBlockCoverage: true,
              ranges: [{ startOffset: sumStart, endOffset: sumEnd, count: 2 }],
            },
            {
              functionName: 'unused',
              isBlockCoverage: false,
              ranges: [{ startOffset: unusedStart, endOffset: unusedEnd, count: 0 }],
            },
          ],
        },
      ],
      runner: 'playwright',
      rootDir,
      entryFilter: (e) => e.url.includes('127.0.0.1'),
      sourceFilter: (s) => s.includes('src/math.ts'),
      thresholds: { lines: 40 },
    });

    expect(report.thresholdPassed).toBe(true);
    expect(report.files).toHaveLength(1);
    expect(report.files[0].filePath).toBe('src/math.ts');
    expect(report.files[0].lineHits).toEqual({
      '2': 2,
      '3': 2,
      '5': 0,
      '6': 0,
    });
  });

  it('excludes files outside rootDir to prevent .. traversal', async () => {
    const parent = makeTempDir('zen-cov-parent-');
    const rootDir = path.join(parent, 'workspace');
    fs.mkdirSync(rootDir, { recursive: true });
    const outsideFile = path.join(parent, 'outside.js');
    const code = 'export const x = 1;\n';
    fs.writeFileSync(outsideFile, code, 'utf8');

    const report = await collectV8Coverage({
      entries: [
        {
          url: pathToFileURL(outsideFile).href,
          source: code,
          functions: [
            {
              functionName: '',
              isBlockCoverage: true,
              ranges: [{ startOffset: 0, endOffset: code.length, count: 1 }],
            },
          ],
        },
      ],
      rootDir,
    });

    expect(report.files).toHaveLength(0);
    expect(report.summary.linesTotal).toBe(0);
    expect(report.summary.linesPct).toBeNull();
  });
});
