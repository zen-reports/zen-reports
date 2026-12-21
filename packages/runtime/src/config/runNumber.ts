import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';
import type { HistoryConfig } from '@zen-reports/zen-core';
import { resolveHistoryDbPath } from '../runHistoryWriter.js';
import { countLegacyJsonlRuns } from './legacyRuns.js';

/**
 * Resolves the next monotonic run number for a `#{N}` test run name.
 *
 * Prefers the highest number embedded in existing `history_runs` names (e.g. "#135")
 * so numbers stay monotonic after pruning; falls back to the stored run count, then
 * to the unique run ids in legacy `.jsonl` files.
 *
 * @param cwd - Current working directory.
 * @param outputDir - Report output directory (relative or absolute).
 * @param history - User history configuration, if any.
 * @returns Next run number to embed in the test run name (minimum 1).
 */
export function resolveRunNumber(cwd: string, outputDir: string, history?: HistoryConfig): number {
  try {
    const dbPath = resolveHistoryDbPath(cwd, path.resolve(cwd, outputDir), history);

    if (fs.existsSync(dbPath)) {
      try {
        const req = createRequire(import.meta.url);
        const sqlite = req('node:sqlite');
        if (sqlite && typeof sqlite.DatabaseSync === 'function') {
          const db = new sqlite.DatabaseSync(dbPath, { open: true, readOnly: true });
          try {
            const countRow = db.prepare('SELECT COUNT(*) as count FROM history_runs').get() as
              { count: number } | undefined;
            const totalCount = countRow && typeof countRow.count === 'number' ? countRow.count : 0;

            let maxNumberFound = 0;

            // Find the maximum existing run number embedded in run_name (e.g., "#135" or "Run 135")
            // so numbers remain strictly monotonic even after pruning/deleting older runs.
            // Safely verify if run_name column exists (in case table was created with custom/minimal schema).
            try {
              const recentRuns = db
                .prepare(
                  'SELECT run_name FROM history_runs WHERE run_name IS NOT NULL ORDER BY started_at DESC LIMIT 100'
                )
                .all() as { run_name: string }[];

              for (const item of recentRuns) {
                if (!item.run_name) continue;
                const match = item.run_name.match(/#(\d+)\b/);
                if (match) {
                  const num = parseInt(match[1], 10);
                  if (!isNaN(num) && num > maxNumberFound) {
                    maxNumberFound = num;
                  }
                }
              }
            } catch {
              /* ignore missing columns if custom schema */
            }

            if (maxNumberFound > 0) {
              return maxNumberFound + 1;
            }
            if (totalCount > 0) {
              return totalCount + 1;
            }
            // Empty database: fall through to the legacy JSONL probe.
          } finally {
            db.close();
          }
        }
      } catch {
        /* fallback to file system / legacy checks */
      }
    }

    // Probe the human-readable history.json export (plain file, no SQLite locking).
    // This is a fallback for the rare case where the SQLite database is locked or
    // otherwise unreadable while the export exists.
    const historyJsonPath = path.resolve(cwd, outputDir, 'history.json');
    if (fs.existsSync(historyJsonPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(historyJsonPath, 'utf8')) as {
          runs?: { run_name?: string }[];
        };
        const maxNumber = (data.runs ?? []).reduce((current, run) => {
          const match = (run.run_name ?? '').match(/#(\d+)\b/);
          return match ? Math.max(current, parseInt(match[1], 10)) : current;
        }, 0);
        if (maxNumber > 0) {
          return maxNumber + 1;
        }
      } catch {
        /* corrupt history.json — continue to legacy probe */
      }
    }

    const legacyCount = countLegacyJsonlRuns(path.resolve(cwd, outputDir, 'runs'));
    if (legacyCount > 0) {
      return legacyCount + 1;
    }
  } catch {
    /* fall through to default */
  }

  return 1;
}
