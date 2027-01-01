import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CoverageReportPayload } from '@zen-reports/zen-core';

/**
 * Writes a canonical `CoverageReportPayload` JSON file (`coverage-final.json` by default).
 *
 * @param report - Canonical coverage report payload.
 * @param outputDir - Target directory for the JSON file.
 * @param filename - Output filename (defaults to `'coverage-final.json'`).
 * @returns Absolute path to the written JSON file.
 */
export function writeJsonCoverageReport(
  report: CoverageReportPayload,
  outputDir: string,
  filename = 'coverage-final.json'
): string {
  fs.mkdirSync(outputDir, { recursive: true });
  const jsonPath = path.join(outputDir, filename);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  return jsonPath;
}
