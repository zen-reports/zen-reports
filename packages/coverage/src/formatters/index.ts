import * as path from 'node:path';
import { formatCliReport } from './cli.js';
import { generateHtmlCoverageReport } from './html.js';
import { writeJsonCoverageReport } from './json.js';
import { formatMarkdownReport, writeMarkdownReport } from './markdown.js';
import { evaluateCoverageThresholds } from '../v8Mapper.js';
import type { GenerateCoverageReportsOptions, GenerateCoverageReportsResult } from '../types.js';

/**
 * Dispatches a `CoverageReportPayload` to all configured output formatters (`cli`, `markdown`,
 * `html`, `json`) and evaluates coverage thresholds.
 *
 * @param options - Formatting options, output directory, and report payload.
 * @returns Summary of generated outputs, file paths, and threshold pass/fail status.
 */
export function generateCoverageReports(
  options: GenerateCoverageReportsOptions
): GenerateCoverageReportsResult {
  const formats = options.formats ?? ['cli', 'json'];
  const outputDir = path.resolve(options.outputDir ?? 'coverage');
  const result: GenerateCoverageReportsResult = {
    thresholdPassed:
      options.report.thresholdPassed !== undefined
        ? options.report.thresholdPassed
        : evaluateCoverageThresholds(options.report.summary, options.report.thresholds),
  };

  for (const format of formats) {
    if (format === 'cli') {
      const cli = formatCliReport(options.report, {
        name: options.name,
        failOnThreshold: options.failOnThreshold,
      });
      console.log(`\n${cli.output}\n`);
      result.cliOutput = cli.output;
      result.thresholdPassed = cli.thresholdPassed;
    } else if (format === 'markdown') {
      result.markdownOutput = formatMarkdownReport(options.report, options.name);
      result.markdownPath = writeMarkdownReport(options.report, outputDir, {
        title: options.name,
        writeGithubStepSummary: options.writeGithubStepSummary,
      });
    } else if (format === 'html') {
      result.htmlPath = generateHtmlCoverageReport(options.report, outputDir, {
        name: options.name,
        rootDir: options.rootDir,
        sourceContents: options.sourceContents,
      });
    } else if (format === 'json') {
      result.jsonPath = writeJsonCoverageReport(options.report, outputDir, options.jsonFilename);
    }
  }

  if (result.thresholdPassed === false && options.failOnThreshold !== false) {
    process.exitCode = 1;
  }

  return result;
}
