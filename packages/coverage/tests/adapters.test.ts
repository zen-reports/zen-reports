/* cspell:ignore AACA */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { runNodeTestsWithCoverage } from '../src/node.js';
import { createPlaywrightCoverageCollector } from '../src/playwright.js';
import vitestModule, { ZenVitestCoverageProvider } from '../src/vitest.js';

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

describe('Playwright coverage adapter', () => {
  it('buffers raw entries across workers and generates json + html reports', async () => {
    const rootDir = makeTempDir('zen-pw-cov-');
    const outDir = path.join(rootDir, 'coverage-e2e');
    const srcDir = path.join(rootDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });

    const code = 'export function hello() {\n  return "world";\n}\n';
    const filePath = path.join(srcDir, 'hello.js');
    fs.writeFileSync(filePath, code, 'utf8');

    const collector = createPlaywrightCoverageCollector({
      outputDir: outDir,
      rootDir,
      formats: ['json', 'html'],
      entryFilter: (entry) => entry.url.includes('hello.js'),
    });

    await collector.add([
      {
        url: pathToFileURL(filePath).href,
        source: code,
        functions: [
          {
            functionName: 'hello',
            isBlockCoverage: true,
            ranges: [{ startOffset: 7, endOffset: code.length - 1, count: 1 }],
          },
        ],
      },
    ]);

    const report = await collector.generate();
    expect(report.runner).toBe('playwright');
    expect(report.files).toHaveLength(1);
    expect(report.files[0].filePath).toBe('src/hello.js');
    expect(report.summary.linesPct).toBe(100);
    expect(fs.existsSync(path.join(outDir, 'coverage-final.json'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, '.zen-coverage-raw'))).toBe(false);

    // Calling generate() again (e.g. from globalTeardown after reporter.onEnd) must preserve the report
    const secondReport = await collector.generate();
    expect(secondReport.files).toHaveLength(1);
    expect(secondReport.summary.linesPct).toBe(100);
  });
});

describe('Node test coverage adapter', () => {
  it('runs node --test with NODE_V8_COVERAGE on TypeScript and collects lineHits', async () => {
    const rootDir = makeTempDir('zen-node-test-');
    const srcDir = path.join(rootDir, 'src');
    const outDir = path.join(rootDir, 'coverage');
    fs.mkdirSync(srcDir, { recursive: true });

    fs.writeFileSync(
      path.join(srcDir, 'math.ts'),
      [
        'export function multiply(a: number, b: number): number {',
        '  return a * b;',
        '}',
        'export function unusedHelper(x: number): number {',
        '  return x + 1;',
        '}',
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(
      path.join(rootDir, 'math.test.ts'),
      [
        'import test from "node:test";',
        'import assert from "node:assert/strict";',
        'import { multiply } from "./src/math.ts";',
        'test("multiplies", () => { assert.equal(multiply(3, 4), 12); });',
      ].join('\n'),
      'utf8'
    );

    const { exitCode, report } = await runNodeTestsWithCoverage({
      cwd: rootDir,
      rootDir,
      outputDir: outDir,
      formats: ['json'],
      include: ['src/**'],
      testArgs: ['math.test.ts'],
      failOnThreshold: false,
    });

    expect(exitCode).toBe(0);
    expect(report.runner).toBe('node');
    expect(report.files).toHaveLength(1);
    expect(report.files[0].filePath).toBe('src/math.ts');
    expect(report.files[0].lineHits?.['2']).toBeGreaterThan(0);
    expect(report.files[0].lineHits?.['5']).toBe(0);
    expect(fs.existsSync(path.join(outDir, 'coverage-final.json'))).toBe(true);
  });
});

describe('Vitest custom coverage provider adapter', () => {
  it('exposes Vitest CoverageProviderModule methods and remaps Vite source maps', async () => {
    expect(typeof vitestModule.startCoverage).toBe('function');
    expect(typeof vitestModule.takeCoverage).toBe('function');
    expect(typeof vitestModule.stopCoverage).toBe('function');
    expect(typeof vitestModule.getProvider).toBe('function');

    const rootDir = makeTempDir('zen-vitest-cov-');
    const reportsDir = path.join(rootDir, 'coverage');
    const srcDir = path.join(rootDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });

    const tsSource = 'export function greet(name: string): string {\n  return `Hi ${name}`;\n}\n';
    const tsPath = path.join(srcDir, 'greet.ts');
    fs.writeFileSync(tsPath, tsSource, 'utf8');

    const transformedCode = 'export function greet(name) {\n  return `Hi ${name}`;\n}\n';
    const rawChunkDir = path.join(reportsDir, '.tmp-zen-coverage');
    fs.mkdirSync(rawChunkDir, { recursive: true });
    const rawChunkFile = path.join(rawChunkDir, 'chunk-1.json');
    fs.writeFileSync(
      rawChunkFile,
      JSON.stringify({
        result: [
          {
            url: pathToFileURL(tsPath).href,
            startOffset: 0,
            functions: [
              {
                functionName: 'greet',
                isBlockCoverage: true,
                ranges: [{ startOffset: 7, endOffset: transformedCode.length - 1, count: 1 }],
              },
            ],
          },
        ],
      }),
      'utf8'
    );

    const provider = vitestModule.getProvider();
    expect(provider).toBeInstanceOf(ZenVitestCoverageProvider);

    provider.initialize({
      config: {
        root: rootDir,
        coverage: {
          enabled: true,
          reportsDirectory: reportsDir,
          include: ['src/**'],
          reporter: ['json', 'html'],
        },
      },
      getRootProject: () => ({
        config: { root: rootDir },
        vite: {
          environments: {
            ssr: {
              transformRequest: async () => ({
                code: transformedCode,
                map: {
                  version: 3,
                  sources: [tsPath],
                  sourcesContent: [tsSource],
                  mappings: 'AAAA;AACA;AACA',
                },
              }),
            },
          },
        },
      }),
    });

    provider.onAfterSuiteRun({
      coverage: rawChunkFile,
      environment: 'ssr',
      testFiles: ['greet.test.ts'],
    });

    const report = await provider.generateCoverage({ allTestsRun: true });
    expect(report.runner).toBe('vitest');
    expect(report.files).toHaveLength(1);
    expect(report.files[0].filePath).toBe('src/greet.ts');
    expect(report.summary.linesPct).toBe(100);

    await provider.reportCoverage(report, { allTestsRun: true });
    expect(fs.existsSync(path.join(reportsDir, 'coverage-final.json'))).toBe(true);
    expect(fs.existsSync(path.join(reportsDir, 'index.html'))).toBe(true);
  });
});
