import type { AttachmentNotice } from '@zen-reports/zen-core';
import type { ProjectSummaryRow } from './types.js';

/**
 * Safely casts an unknown value to a string or null.
 *
 * @param val - The value to cast.
 * @returns The string value or null.
 */
export function optString(val: unknown): string | null {
  return val !== null && val !== undefined ? String(val) : null;
}

/**
 * Safely casts an unknown value to a number or null.
 *
 * @param val - The value to cast.
 * @returns The numeric value or null.
 */
export function optNumber(val: unknown): number | null {
  return val !== null && val !== undefined ? Number(val) : null;
}

/**
 * Emits a formatted console warning for a corrupted JSON line encountered during migration.
 *
 * @param file - Name or path of the JSONL file.
 * @param lineNum - 1-based line number in the file.
 * @param err - Parser error encountered.
 * @param runId - Optional run ID if known for the current file.
 * @returns {void}
 */
export function warnCorruptedLine(
  file: string,
  lineNum: number,
  err: unknown,
  runId?: string
): void {
  const runIdSuffix = runId ? `, run_id: "${runId}"` : '';
  const message = (err as Error)?.message || String(err);
  console.warn(
    `\x1b[33m⚠\x1b[0m [history migrate] Corrupted JSON line in "${file}" (line ${lineNum}${runIdSuffix}): ${message}. Skipping line.`
  );
}

/**
 * Safely parses a JSON serialized array of strings, validating element types.
 *
 * @param value - Raw database value to parse.
 * @returns Array of validated strings, or undefined if parsing or type validation fails.
 */
export function parseStringArray(value: unknown): string[] | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(String(value));
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((v) => typeof v === 'string')) {
      return parsed;
    }
  } catch {
    // Malformed JSON fallback
  }
  return undefined;
}

/**
 * Safely parses a JSON serialized array of structured {@linkcode AttachmentNotice} records.
 *
 * @param value - Raw database value to parse.
 * @returns Array of validated attachment notice objects, or undefined when empty or malformed.
 */
export function parseAttachmentNotices(value: unknown): AttachmentNotice[] | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(String(value));
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return undefined;
    }
    const valid = parsed.every((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
      const obj = entry as Record<string, unknown>;
      const attachment = obj.attachment as Record<string, unknown> | undefined;
      return (
        (obj.severity === 'warning' || obj.severity === 'error') &&
        typeof obj.category === 'string' &&
        obj.category.trim().length > 0 &&
        typeof obj.reason === 'string' &&
        obj.reason.trim().length > 0 &&
        Boolean(
          attachment &&
          typeof attachment === 'object' &&
          !Array.isArray(attachment) &&
          typeof attachment.name === 'string' &&
          attachment.name.trim().length > 0
        )
      );
    });
    return valid ? (parsed as AttachmentNotice[]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Derives a single summary status for the latest run of a project.
 *
 * Mirrors the Zen server's `GET /api/v1/projects` status derivation so local and remote
 * history report identically.
 *
 * @param row - Latest run outcome counts for the project.
 * @returns `'failed'`, `'passed'`, or `'skipped'`.
 */
export function deriveRunStatus(row: ProjectSummaryRow): 'failed' | 'passed' | 'skipped' {
  if (row.run_failed > 0 || row.run_timed_out > 0 || row.run_interrupted > 0) {
    return 'failed';
  }
  if (row.run_passed > 0 || row.run_flaky > 0) {
    return 'passed';
  }
  return 'skipped';
}
