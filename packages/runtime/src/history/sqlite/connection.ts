import * as fs from 'fs';
import * as path from 'path';
import type { SqliteDatabase } from './types.js';

/**
 * Opens (or creates) the SQLite database file and applies runtime pragmas.
 *
 * Ensures the parent directory exists, dynamically imports `node:sqlite` (so older Node
 * environments fail with a clear message rather than a syntax error), and configures WAL
 * journaling, caching, foreign keys, and a busy timeout so concurrent readers/writers wait
 * instead of failing immediately with "database is locked".
 *
 * @param dbPath - Absolute or relative path to the SQLite database file.
 * @param busyTimeoutMs - Milliseconds to wait on a locked database before erroring.
 * @returns The opened database connection.
 * @throws When `node:sqlite` is unavailable (Node.js < 24).
 */
export async function openDatabase(dbPath: string, busyTimeoutMs: number): Promise<SqliteDatabase> {
  // PRAGMA values are interpolated into SQL text (PRAGMAs do not accept bound
  // parameters), so validate the timeout is a finite non-negative integer first.
  if (!Number.isInteger(busyTimeoutMs) || busyTimeoutMs < 0) {
    throw new Error(
      `Invalid busyTimeoutMs: expected a non-negative integer, got ${String(busyTimeoutMs)}`
    );
  }

  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  let DatabaseSyncConstructor: (new (location: string) => SqliteDatabase) | undefined;

  try {
    // Dynamic import to prevent syntax or module errors on older Node environments
    const sqliteModule = await import('node:sqlite');
    DatabaseSyncConstructor = sqliteModule.DatabaseSync as unknown as new (
      location: string
    ) => SqliteDatabase;
  } catch {
    throw new Error(
      'node:sqlite is not available. Please ensure you are running on Node.js >= 24.0.0'
    );
  }

  const db = new DatabaseSyncConstructor(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA cache_size = -64000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);

  return db;
}
