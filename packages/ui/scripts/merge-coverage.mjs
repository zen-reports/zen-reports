import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { computeCoveragePct, normalizeCoverageFilePath } from '@zen-reports/zen-core';
import {
  computeFileMetricsFromLineHits,
  generateCoverageReports,
  mergeCoverageReports,
  summarizeCoverageFiles,
} from '@zen-reports/zen-coverage';

const uiRoot = resolve(import.meta.dirname, '..');
const unitJsonPath = resolve(uiRoot, 'coverage/coverage-final.json');
const e2eJsonPath = resolve(uiRoot, 'coverage-e2e/coverage-final.json');
const outDir = resolve(uiRoot, 'coverage-combined');

/**
 * Converts a legacy Istanbul `coverage-final.json` object (when emitted by Vitest's
 * built-in `v8` provider) into a canonical `CoverageReportPayload` so it can be merged
 * with `@zen-reports/zen-coverage` reports without Istanbul runtime dependencies.
 *
 * @param raw - Parsed JSON object from `coverage-final.json`.
 * @returns Canonical `CoverageReportPayload`.
 */
function toCanonicalPayload(raw) {
  if (raw && raw.schemaVersion === 1 && Array.isArray(raw.files)) {
    return raw;
  }

  const files = [];
  for (const [absPath, entry] of Object.entries(raw || {})) {
    const rel = normalizeCoverageFilePath(relative(uiRoot, absPath));
    if (!rel || !entry || typeof entry !== 'object') continue;

    const lineHits = {};
    const stmtMap = entry.statementMap || {};
    const stmtHits = entry.s || {};
    for (const [stmtId, loc] of Object.entries(stmtMap)) {
      const startLine = loc?.start?.line;
      if (!Number.isInteger(startLine) || startLine <= 0) continue;
      const key = String(startLine);
      const count = Number(stmtHits[stmtId] ?? 0);
      lineHits[key] = Math.max(lineHits[key] ?? 0, count);
    }

    const summary = computeFileMetricsFromLineHits(lineHits);
    files.push({
      filePath: rel,
      summary: {
        ...summary,
        linesPct: computeCoveragePct(summary.linesCovered, summary.linesTotal),
      },
      lineHits,
    });
  }

  return {
    schemaVersion: 1,
    runner: 'vitest',
    generatedAt: new Date().toISOString(),
    summary: summarizeCoverageFiles(files),
    files,
  };
}

const payloads = [];
for (const filePath of [unitJsonPath, e2eJsonPath]) {
  if (!existsSync(filePath)) {
    console.warn(`Skipping missing coverage file: ${filePath}`);
    continue;
  }
  const raw = JSON.parse(readFileSync(filePath, 'utf8'));
  payloads.push(toCanonicalPayload(raw));
}

const merged = mergeCoverageReports(payloads, { runner: 'merged' });
generateCoverageReports({
  report: merged,
  formats: ['cli', 'html', 'json'],
  outputDir: outDir,
  rootDir: uiRoot,
  name: 'Combined Zen UI Coverage',
});

console.log(`\nCombined UI coverage report written to: ${outDir}`);
