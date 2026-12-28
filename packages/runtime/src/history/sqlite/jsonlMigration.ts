import * as fs from 'fs';
import * as path from 'path';
import { StringDecoder } from 'node:string_decoder';
import { deriveProjectId } from '../../runHistory.js';
import type { MigrationResult } from '../migration.js';
import { optNumber, optString, warnCorruptedLine } from './coerce.js';
import type { SqliteDatabase } from './types.js';

/**
 * Raw run header fields parsed from a legacy JSONL run record.
 */
interface LegacyRunRecord extends Record<string, unknown> {
  run_id: string;
}

/** Chunk size used when peeking at a legacy JSONL file's first valid run record. */
const HEADER_READ_CHUNK_BYTES = 64 * 1024;

/** Buffered corrupted-line warning captured while scanning for a file header. */
interface BufferedParseWarning {
  lineNumber: number;
  error: unknown;
}

/** Result of peeking at a legacy JSONL file for its first valid run record. */
type HeaderReadResult =
  | { status: 'empty' }
  | { status: 'missing'; warnings: BufferedParseWarning[] }
  | {
      status: 'found';
      record: LegacyRunRecord;
      lineIndex: number;
      warnings: BufferedParseWarning[];
    };

/**
 * Attempts to parse a single JSONL line as a run header carrying a `run_id`.
 *
 * @param rawLine - Raw line text read from disk.
 * @param lineIndex - Zero-based line index used for buffered warnings.
 * @param warnings - Warning buffer appended to when JSON parsing fails.
 * @returns Parsed `LegacyRunRecord` when present, otherwise `null`.
 */
function parseHeaderLine(
  rawLine: string,
  lineIndex: number,
  warnings: BufferedParseWarning[]
): LegacyRunRecord | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && parsed.run_id) {
      return parsed as LegacyRunRecord;
    }
  } catch (parseErr) {
    warnings.push({ lineNumber: lineIndex + 1, error: parseErr });
  }
  return null;
}

/**
 * Reads a legacy JSONL file incrementally until it finds the first parseable line carrying a
 * `run_id`, avoiding a full-file read for runs that are already present in SQLite.
 *
 * Parse warnings for corrupted lines before the header are buffered so callers can suppress
 * them when skipping an already-migrated run.
 *
 * @param filePath - Absolute path to the legacy JSONL file.
 * @returns Header scan outcome (`empty`, `missing`, or `found`) with any buffered warnings.
 */
function readFirstRunRecord(filePath: string): HeaderReadResult {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(HEADER_READ_CHUNK_BYTES);
    const decoder = new StringDecoder('utf8');
    const warnings: BufferedParseWarning[] = [];
    let remainder = '';
    let lineIndex = 0;
    let sawBytes = false;

    while (true) {
      const bytesRead = fs.readSync(fd, buf, 0, HEADER_READ_CHUNK_BYTES, null);
      if (bytesRead === 0) break;
      sawBytes = true;

      const chunk = remainder + decoder.write(buf.subarray(0, bytesRead));
      const parts = chunk.split('\n');
      remainder = parts.pop() ?? '';

      for (const line of parts) {
        const record = parseHeaderLine(line, lineIndex, warnings);
        if (record) {
          return { status: 'found', record, lineIndex, warnings };
        }
        lineIndex++;
      }
    }

    if (!sawBytes) {
      return { status: 'empty' };
    }

    const finalRecord = parseHeaderLine(remainder + decoder.end(), lineIndex, warnings);
    if (finalRecord) {
      return { status: 'found', record: finalRecord, lineIndex, warnings };
    }

    return { status: 'missing', warnings };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Inserts one migrated run header into `history_runs`.
 *
 * @param stmt - Prepared insert statement for legacy runs.
 * @param runId - Resolved run identifier.
 * @param firstRow - Parsed legacy run record.
 * @param migratedProjectId - Project identifier resolved for the run.
 * @returns {void}
 */
function insertLegacyRun(
  stmt: { run(...params: unknown[]): void },
  runId: string,
  firstRow: LegacyRunRecord,
  migratedProjectId: string
): void {
  stmt.run(
    runId,
    String(firstRow.run_name || 'Test Run'),
    migratedProjectId,
    String(firstRow.project_name || 'Project'),
    String(firstRow.started_at || new Date().toISOString()),
    String(firstRow.ended_at || new Date().toISOString()),
    Number(firstRow.run_duration_ms || 0),
    optNumber(firstRow.run_sequential_duration_ms),
    Number(firstRow.run_total || 0),
    Number(firstRow.run_passed || 0),
    Number(firstRow.run_flaky || 0),
    Number(firstRow.run_failed || 0),
    Number(firstRow.run_skipped || 0),
    Number(firstRow.run_timed_out || 0),
    Number(firstRow.run_interrupted || 0),
    optNumber(firstRow.run_workers),
    Number(firstRow.run_projects || 1),
    Number(firstRow.step_assertions || 0),
    Number(firstRow.step_actions || 0),
    Number(firstRow.step_network || 0),
    Number(firstRow.step_hooks || 0),
    Number(firstRow.step_waits || 0),
    Number(firstRow.step_others || 0),
    optString(firstRow.git_branch),
    optString(firstRow.git_commit),
    optString(firstRow.git_commit_full),
    optString(firstRow.runner_version),
    optString(firstRow.runner),
    optString(firstRow.os_name)
  );
}

/**
 * Inserts one migrated test case execution from a legacy JSONL record.
 *
 * @param stmt - Prepared insert statement for legacy test cases.
 * @param runId - Run identifier the case belongs to.
 * @param r - Parsed test case record.
 * @returns {void}
 */
function insertLegacyTestCase(
  stmt: { run(...params: unknown[]): void },
  runId: string,
  r: Record<string, unknown>
): void {
  stmt.run(
    runId,
    String(r.file || ''),
    String(r.suite || ''),
    String(r.title || ''),
    String(r.project || ''),
    String(r.status || 'passed'),
    Math.round(Number(r.duration_ms || 0)),
    Number(r.attempts || 1),
    Number(r.failed_attempts || 0),
    r.passed_on_retry ? 1 : 0,
    optString(r.error_message),
    optString(r.error_stack),
    optString(r.error_file),
    optNumber(r.error_line),
    r.tags ? (typeof r.tags === 'string' ? r.tags : JSON.stringify(r.tags)) : null
  );
}

/**
 * Migrates historic test runs from individual JSONL files into the SQLite database.
 *
 * Scans each file line-by-line for the first valid run record, resiliently skipping corrupted
 * lines while importing all remaining valid test case executions. Files whose `run_id` already
 * exists in the database are skipped.
 *
 * @param db - Open SQLite database connection.
 * @param runsDir - Directory containing JSONL files.
 * @param deleteSourceFiles - If true, removes source JSONL files after a successful migration.
 * @returns Migration result counts and duration.
 */
export function migrateLegacyRunsDir(
  db: SqliteDatabase,
  runsDir: string,
  deleteSourceFiles = false
): MigrationResult {
  const start = Date.now();

  if (!fs.existsSync(runsDir)) {
    return {
      totalFiles: 0,
      migratedRuns: 0,
      migratedTestCases: 0,
      skippedRuns: 0,
      durationMs: 0,
    };
  }

  const files = fs.readdirSync(runsDir).filter((f) => f.endsWith('.jsonl'));
  if (files.length === 0) {
    return {
      totalFiles: 0,
      migratedRuns: 0,
      migratedTestCases: 0,
      skippedRuns: 0,
      durationMs: 0,
    };
  }

  const existingRows = db.prepare('SELECT run_id FROM history_runs').all() as { run_id: string }[];
  const existingRunIds = new Set(existingRows.map((r) => r.run_id));

  const insertRunStmt = db.prepare(`
    INSERT OR IGNORE INTO history_runs (
      run_id, run_name, project_id, project_name, started_at, ended_at,
      run_duration_ms, run_sequential_duration_ms, run_total,
      run_passed, run_flaky, run_failed, run_skipped, run_timed_out, run_interrupted,
      run_workers, run_projects, step_assertions, step_actions,
      step_network, step_hooks, step_waits, step_others,
      git_branch, git_commit, git_commit_full,
      runner_version, runner, os_name
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?
    )
  `);

  const insertTestStmt = db.prepare(`
    INSERT INTO history_test_cases (
      run_id, file, suite, title, project, status,
      duration_ms, attempts, failed_attempts, passed_on_retry,
      error_message, error_stack, error_file, error_line, tags
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?
    )
  `);

  let migratedRuns = 0;
  let migratedTestCases = 0;
  let skippedRuns = 0;
  let latestMigratedStartedAt = '';
  let latestMigratedProjectId: string | undefined;
  const filesToDelete: string[] = [];

  db.exec('BEGIN TRANSACTION;');

  try {
    for (const file of files) {
      const filePath = path.join(runsDir, file);
      // Peek at the first valid run_id before reading the entire file so already-migrated runs skip cheaply.
      const header = readFirstRunRecord(filePath);

      if (header.status === 'empty') {
        continue;
      }

      if (header.status === 'missing') {
        for (const w of header.warnings) {
          warnCorruptedLine(file, w.lineNumber, w.error);
        }
        console.warn(
          `\x1b[33m⚠\x1b[0m [history migrate] Could not find any valid test record with a run_id in "${file}". Skipping entire file.`
        );
        continue;
      }

      const { record: firstRow, lineIndex: firstRowIndex, warnings: headerWarnings } = header;
      const runId = String(firstRow.run_id);

      if (existingRunIds.has(runId)) {
        skippedRuns++;
        if (deleteSourceFiles) {
          filesToDelete.push(filePath);
        }
        continue;
      }

      for (const w of headerWarnings) {
        warnCorruptedLine(file, w.lineNumber, w.error);
      }

      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split('\n');

      const migratedProjectName = String(firstRow.project_name || 'Project');
      const migratedProjectId =
        optString(firstRow.project_id) || deriveProjectId(migratedProjectName);
      const migratedStartedAt = String(firstRow.started_at || new Date().toISOString());

      insertLegacyRun(insertRunStmt, runId, firstRow, migratedProjectId);

      existingRunIds.add(runId);
      migratedRuns++;
      if (migratedStartedAt >= latestMigratedStartedAt) {
        latestMigratedStartedAt = migratedStartedAt;
        latestMigratedProjectId = migratedProjectId;
      }

      for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        const line = lines[lineIndex];
        if (!line.trim()) continue;

        let r: Record<string, unknown>;
        if (lineIndex === firstRowIndex) {
          r = firstRow;
        } else {
          try {
            const parsed = JSON.parse(line);
            if (!parsed || typeof parsed !== 'object') {
              continue;
            }
            r = parsed as Record<string, unknown>;
          } catch (parseErr) {
            // Lines after firstRowIndex were not visited during the initial header scan
            if (lineIndex > firstRowIndex) {
              warnCorruptedLine(file, lineIndex + 1, parseErr, runId);
            }
            continue;
          }
        }

        if (!r.title && !r.file) continue;

        insertLegacyTestCase(insertTestStmt, runId, r);
        migratedTestCases++;
      }

      if (deleteSourceFiles) {
        filesToDelete.push(filePath);
      }
    }

    if (latestMigratedProjectId) {
      db.prepare("INSERT OR IGNORE INTO history_meta (key, value) VALUES ('project_id', ?)").run(
        latestMigratedProjectId
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  if (deleteSourceFiles) {
    for (const f of filesToDelete) {
      try {
        fs.unlinkSync(f);
      } catch {
        /* ignore deletion error */
      }
    }
    try {
      const remaining = fs.readdirSync(runsDir);
      if (remaining.length === 0) {
        fs.rmdirSync(runsDir);
      }
    } catch {
      /* ignore rmdir error */
    }
  }

  return {
    totalFiles: files.length,
    migratedRuns,
    migratedTestCases,
    skippedRuns,
    durationMs: Date.now() - start,
  };
}
