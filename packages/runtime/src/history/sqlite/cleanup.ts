import * as fs from 'fs';
import * as path from 'path';
import { computePassRate, isPathContained } from '@zen-reports/zen-core';
import type {
  CleanHistoryOptions,
  CleanHistoryResult,
  ConflictingRunDetail,
  RunSummaryRow,
  SqliteDatabase,
} from './types.js';

/**
 * Maximum number of bound parameters per `IN (...)` list. SQLite's
 * SQLITE_MAX_VARIABLE_NUMBER is 999 on older builds and 32766 on modern ones;
 * chunking well below both keeps cleanup working for arbitrarily large run sets.
 */
const IN_CHUNK_SIZE = 500;

/**
 * Splits a list into chunks of at most `size` items.
 *
 * @param items - Items to split.
 * @param size - Maximum chunk size (must be positive).
 * @returns Array of chunks; empty when `items` is empty.
 */
function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Resolves the base directory used to locate attachment files on disk.
 *
 * @param outputDir - Optional explicit output directory (resolved against cwd).
 * @param dbPath - Database file path used as the fallback base directory.
 * @returns Absolute directory attachment paths are resolved against.
 */
function resolveAttachmentBaseDir(outputDir: string | undefined, dbPath: string): string {
  return outputDir ? path.resolve(process.cwd(), outputDir) : path.dirname(dbPath);
}

/**
 * Resolves an attachment row's stored file path against the base directory,
 * rejecting anything that escapes it.
 *
 * A crafted or imported `history.db` could carry `../../...` or absolute
 * `file_path` values; deletion and counting must never touch files outside
 * the attachment base directory.
 *
 * @param filePath - Raw `file_path` value from the database row.
 * @param baseDir - Absolute directory attachment paths are resolved against.
 * @returns Contained absolute path, or `null` when the value is empty or escapes `baseDir`.
 */
function resolveContainedAttachmentPath(filePath: string, baseDir: string): string | null {
  if (!filePath) return null;
  const cleanPath = filePath.replace(/^\.[/\\]/, '');
  const fullPath = path.resolve(baseDir, cleanPath);
  return isPathContained(fullPath, baseDir, path.sep) ? fullPath : null;
}

/**
 * Resolves unique contained attachment file paths belonging to `targetRunIds` that are
 * not referenced by any surviving run outside `targetRunIds`.
 *
 * @param db - Open SQLite database connection.
 * @param targetRunIds - Run IDs being deleted (or previewed for deletion).
 * @param baseDir - Absolute directory attachment paths are resolved against.
 * @returns Deduplicated absolute paths safe to delete or count as removable.
 */
function collectUnreferencedAttachmentPaths(
  db: SqliteDatabase,
  targetRunIds: string[],
  baseDir: string
): string[] {
  if (targetRunIds.length === 0) return [];
  const candidates = new Set<string>();

  if (targetRunIds.length <= IN_CHUNK_SIZE) {
    const placeholders = targetRunIds.map(() => '?').join(',');
    const targetRows = db
      .prepare(
        `SELECT DISTINCT file_path FROM history_attachments WHERE run_id IN (${placeholders})`
      )
      .all(...targetRunIds) as { file_path: string }[];
    for (const row of targetRows) {
      const fullPath = resolveContainedAttachmentPath(row.file_path, baseDir);
      if (fullPath) candidates.add(fullPath);
    }

    if (candidates.size === 0) return [];

    // Single SQL anti-set pass: avoids loading all run IDs or scanning per surviving chunk.
    const survivingRows = db
      .prepare(
        `SELECT DISTINCT file_path FROM history_attachments WHERE run_id NOT IN (${placeholders})`
      )
      .all(...targetRunIds) as { file_path: string }[];
    for (const row of survivingRows) {
      const fullPath = resolveContainedAttachmentPath(row.file_path, baseDir);
      if (fullPath) candidates.delete(fullPath);
    }
    return [...candidates];
  }

  // Bulk fallback (> IN_CHUNK_SIZE target runs): single scan without hitting SQLite's bound-parameter limit.
  const targetRunSet = new Set(targetRunIds);
  const surviving = new Set<string>();
  const allRows = db
    .prepare('SELECT DISTINCT run_id, file_path FROM history_attachments')
    .all() as { run_id: string; file_path: string }[];
  for (const row of allRows) {
    const fullPath = resolveContainedAttachmentPath(row.file_path, baseDir);
    if (!fullPath) continue;
    if (targetRunSet.has(row.run_id)) candidates.add(fullPath);
    else surviving.add(fullPath);
  }
  for (const fullPath of surviving) {
    candidates.delete(fullPath);
  }
  return [...candidates];
}

/**
 * Deletes attachment files from disk, ignoring missing files and deletion errors.
 *
 * @param filePaths - Deduplicated, containment-validated absolute attachment paths.
 * @returns Number of files successfully deleted.
 */
function deleteAttachmentFiles(filePaths: string[]): number {
  let deleted = 0;
  for (const fullPath of filePaths) {
    if (fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
        deleted++;
      } catch {
        /* ignore deletion errors */
      }
    }
  }
  return deleted;
}

/**
 * Counts existing attachment files that would be deleted without removing them.
 *
 * @param filePaths - Deduplicated, containment-validated absolute attachment paths.
 * @returns Number of existing files matching the cleanup target.
 */
function countAttachmentFiles(filePaths: string[]): number {
  let count = 0;
  for (const fullPath of filePaths) {
    if (fs.existsSync(fullPath)) {
      count++;
    }
  }
  return count;
}

/**
 * Resolves the set of runs targeted by a cleanup selector.
 *
 * @param db - Open SQLite database connection.
 * @param options - Cleanup criteria (all, recent, keep, runIds, runId, runName).
 * @returns Target run IDs (ascending start order for `all`, `keep`, and `runIds` selectors; newest-first for `recent`).
 * @throws When no selector is provided, or when `runName` matches more than one run.
 */
function selectTargetRunIds(db: SqliteDatabase, options: CleanHistoryOptions): string[] {
  const { all, recent, keep, runId, runIds, runName } = options;

  let targetRuns: { run_id: string }[];

  if (all) {
    targetRuns = db.prepare('SELECT run_id FROM history_runs ORDER BY started_at ASC').all() as {
      run_id: string;
    }[];
  } else if (Array.isArray(runIds) && runIds.length > 0) {
    const matched: { run_id: string; started_at: string }[] = [];
    // Deduplicate first so identical IDs spanning multiple chunks cannot appear
    // twice in matched or inflate deletedTestCases / deletedAttachments counts.
    const uniqueRunIds = [...new Set(runIds)];
    // Chunk the IN list so thousands of caller-supplied IDs cannot exceed
    // SQLite's bound-parameter limit.
    for (const runIdChunk of chunk(uniqueRunIds, IN_CHUNK_SIZE)) {
      const placeholders = runIdChunk.map(() => '?').join(',');
      matched.push(
        ...(db
          .prepare(`SELECT run_id, started_at FROM history_runs WHERE run_id IN (${placeholders})`)
          .all(...runIdChunk) as { run_id: string; started_at: string }[])
      );
    }
    // Sort globally across chunks so the result stays in ascending start order
    // even when the ID list spans more than one chunk.
    matched.sort((a, b) =>
      a.started_at < b.started_at ? -1 : a.started_at > b.started_at ? 1 : 0
    );
    targetRuns = matched;
  } else if (typeof recent === 'number' && recent > 0) {
    targetRuns = db
      .prepare('SELECT run_id FROM history_runs ORDER BY started_at DESC LIMIT ?')
      .all(recent) as { run_id: string }[];
  } else if (typeof keep === 'number' && keep >= 0) {
    targetRuns = db
      .prepare(
        `SELECT run_id FROM history_runs
         WHERE run_id NOT IN (
           SELECT run_id FROM history_runs ORDER BY started_at DESC LIMIT ?
         )
         ORDER BY started_at ASC`
      )
      .all(keep) as { run_id: string }[];
  } else if (runId) {
    targetRuns = db.prepare('SELECT run_id FROM history_runs WHERE run_id = ?').all(runId) as {
      run_id: string;
    }[];
  } else if (runName) {
    const rawMatches = db
      .prepare(
        `SELECT
           r.run_id,
           r.run_name,
           r.started_at,
           r.git_branch,
           r.executor_name,
           r.executor_email,
           count(DISTINCT t.file) AS run_files,
           r.run_total,
           r.run_passed,
           coalesce(r.run_flaky, 0) AS run_flaky,
           r.run_failed,
           r.run_skipped,
           r.run_timed_out,
           r.run_interrupted
         FROM history_runs r
         LEFT JOIN history_test_cases t ON r.run_id = t.run_id
         WHERE r.run_name = ?
         GROUP BY r.run_id, r.run_name, r.started_at, r.git_branch, r.executor_name, r.executor_email, r.run_total, r.run_passed, r.run_flaky, r.run_failed, r.run_skipped, r.run_timed_out, r.run_interrupted
         ORDER BY r.started_at ASC`
      )
      .all<RunSummaryRow>(runName);

    const matches: ConflictingRunDetail[] = rawMatches.map((m) => ({
      run_id: m.run_id,
      run_name: m.run_name,
      started_at: m.started_at,
      git_branch: m.git_branch,
      run_files: m.run_files,
      run_total: m.run_total,
      pass_rate:
        m.run_total > 0
          ? computePassRate({
              total: m.run_total,
              passed: m.run_passed,
              flaky: m.run_flaky,
              failed: m.run_failed,
              skipped: m.run_skipped,
              timedOut: m.run_timed_out,
              interrupted: m.run_interrupted,
            })
          : 0,
    }));

    if (matches.length > 1) {
      const error = new Error(
        `Multiple runs found matching run name "${runName}". Please specify --run-id instead.`
      ) as Error & { conflictingRuns?: ConflictingRunDetail[] };
      error.conflictingRuns = matches;
      throw error;
    }

    targetRuns = matches.map((m) => ({ run_id: m.run_id }));
  } else {
    throw new Error(
      'Invalid cleanHistory options: specify either all=true, recent=<N>, keep=<N>, runId=<id>, runIds=[...], or runName=<name>.'
    );
  }

  return targetRuns.map((r) => r.run_id);
}

/**
 * Cleans historical runs from the SQLite database and removes corresponding attachment files from disk.
 *
 * @param db - Open SQLite database connection.
 * @param dbPath - Database file path, used to resolve attachment paths by default.
 * @param options - Cleanup criteria (all, recent, keep, runId, dryRun, outputDir).
 * @returns Cleanup outcome with list of affected run IDs, deleted test case counts, and deleted attachment counts.
 */
export function cleanHistory(
  db: SqliteDatabase,
  dbPath: string,
  options: CleanHistoryOptions = {}
): CleanHistoryResult {
  const { dryRun = false, outputDir, vacuum: userVacuum, all } = options;

  const targetRunIds = selectTargetRunIds(db, options);

  if (targetRunIds.length === 0) {
    return {
      deletedRunIds: [],
      deletedTestCases: 0,
      deletedAttachments: 0,
      dryRun,
      vacuumed: false,
    };
  }

  // Count test cases associated with target runs (chunked to respect SQLite's
  // bound-parameter limit for large run sets).
  let deletedTestCases = 0;
  for (const runIdChunk of chunk(targetRunIds, IN_CHUNK_SIZE)) {
    const placeholders = runIdChunk.map(() => '?').join(',');
    const testCasesCountRow = db
      .prepare(`SELECT count(*) as count FROM history_test_cases WHERE run_id IN (${placeholders})`)
      .get(...runIdChunk) as { count?: number } | undefined;
    deletedTestCases += Number(testCasesCountRow?.count || 0);
  }

  const baseDir = resolveAttachmentBaseDir(outputDir, dbPath);

  // Resolve unique attachment file paths no longer referenced by any surviving run
  const attachmentsToPrune = collectUnreferencedAttachmentPaths(db, targetRunIds, baseDir);

  let didVacuum = false;

  if (!dryRun) {
    // Execute DB deletion inside a transaction
    db.exec('BEGIN TRANSACTION;');
    try {
      for (const runIdChunk of chunk(targetRunIds, IN_CHUNK_SIZE)) {
        const placeholders = runIdChunk.map(() => '?').join(',');
        db.prepare(`DELETE FROM history_runs WHERE run_id IN (${placeholders})`).run(...runIdChunk);
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    // Reclaim deleted space:
    // Run full VACUUM only if explicitly requested, or for bulk cleanups (>= 10 runs or all=true)
    const shouldVacuum = userVacuum !== undefined ? userVacuum : all || targetRunIds.length >= 10;
    if (shouldVacuum) {
      try {
        db.exec('VACUUM;');
        didVacuum = true;
      } catch {
        /* ignore vacuum error if locked */
      }
    }
  }

  // Clean up physical attachment files, or count the ones a dry run would remove
  const deletedAttachments = !dryRun
    ? deleteAttachmentFiles(attachmentsToPrune)
    : countAttachmentFiles(attachmentsToPrune);

  return {
    deletedRunIds: targetRunIds,
    deletedTestCases,
    deletedAttachments,
    dryRun,
    vacuumed: didVacuum,
  };
}

/**
 * Deletes runs older than the most recent `limit`, along with their attachment files.
 *
 * Keeps the database bounded after each persisted run. `history_runs` cascades to test cases
 * and attachment rows, so only the run rows are deleted explicitly.
 *
 * @param db - Open SQLite database connection.
 * @param limit - Maximum number of recent runs to retain.
 * @param dbPath - Database file path, used to resolve attachment paths by default.
 * @param outputDir - Optional explicit output directory for attachment resolution.
 * @returns {void}
 */
export function pruneRuns(
  db: SqliteDatabase,
  limit: number,
  dbPath: string,
  outputDir?: string
): void {
  // First find run_ids that will be deleted
  const oldRuns = db
    .prepare(
      `SELECT run_id FROM history_runs
       WHERE run_id NOT IN (
         SELECT run_id FROM history_runs ORDER BY started_at DESC LIMIT ?
       )`
    )
    .all(limit) as { run_id: string }[];

  if (oldRuns.length === 0) return;

  const oldRunIds = oldRuns.map((r) => r.run_id);

  // Find unique attachment paths no longer referenced by any retained run
  const attachmentsToPrune = collectUnreferencedAttachmentPaths(
    db,
    oldRunIds,
    resolveAttachmentBaseDir(outputDir, dbPath)
  );

  // Delete records from database inside a transaction (history_runs cascades to
  // test cases and attachments) so a mid-way failure cannot leave a partial prune.
  db.exec('BEGIN TRANSACTION;');
  try {
    for (const runIdChunk of chunk(oldRunIds, IN_CHUNK_SIZE)) {
      const placeholders = runIdChunk.map(() => '?').join(',');
      db.prepare(`DELETE FROM history_runs WHERE run_id IN (${placeholders})`).run(...runIdChunk);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  // Clean up physical attachment files on disk
  if (attachmentsToPrune.length > 0) {
    deleteAttachmentFiles(attachmentsToPrune);
  }
}

/**
 * Directly repacks the database using VACUUM to reclaim disk space from the freelist.
 *
 * @param db - Open SQLite database connection.
 * @returns {void}
 */
export function vacuumDatabase(db: SqliteDatabase): void {
  db.exec('VACUUM;');
}
