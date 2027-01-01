import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Regression coverage for Vitest worker state persistence.
 *
 * Vitest re-evaluates custom provider modules between isolated test files, so the
 * inspector session must survive module re-evaluation via process-global state
 * rather than module-level bindings.
 */
describe('Vitest worker coverage state', () => {
  it('keeps the inspector session alive across module re-evaluations', async () => {
    type VitestWorkerModule = typeof import('../src/vitest.js');
    const instanceA: VitestWorkerModule = await import('../src/vitest.js');
    // A query-string specifier defeats TS module resolution but forces a fresh module
    // instance in Vitest's runner; the variable form keeps tsc from checking it.
    const reimportSpecifier = '../src/vitest.js?instance=2';
    const instanceB: VitestWorkerModule = await import(reimportSpecifier);

    // Distinct module instances prove state is not riding on module-level bindings.
    expect(instanceB.default).not.toBe(instanceA.default);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-worker-state-'));
    try {
      await instanceA.default.startCoverage({});
      // Instance B has fresh module-level bindings but shares the globalThis state.
      const outFile = await instanceB.default.takeCoverage({ coverageFilesDirectory: dir });
      expect(fs.existsSync(outFile)).toBe(true);
      const chunk = JSON.parse(fs.readFileSync(outFile, 'utf8')) as { result?: unknown[] };
      expect(Array.isArray(chunk.result)).toBe(true);
    } finally {
      await instanceA.default.stopCoverage({});
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
