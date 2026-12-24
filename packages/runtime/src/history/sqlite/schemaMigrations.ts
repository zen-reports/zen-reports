import {
  CREATE_HISTORY_VIEW_SQL,
  CREATE_INDEXES_STATEMENTS,
  CREATE_TABLES_SQL,
} from '../schema.js';
import type { SqliteDatabase } from './types.js';

/**
 * Executes a schema-evolution statement, ignoring failures.
 *
 * Used for additive `ALTER TABLE ... ADD COLUMN` statements that must be idempotent:
 * an existing column (or any other error) is silently skipped so re-initializing an
 * already-migrated database is a no-op.
 *
 * @param db - Open SQLite database connection.
 * @param sql - Statement to execute (typically an additive column migration).
 * @returns {void}
 */
function execIgnored(db: SqliteDatabase, sql: string): void {
  try {
    db.exec(sql);
  } catch {
    /* already present / not applicable */
  }
}

/**
 * Creates the base relational tables for the history database.
 *
 * @param db - Open SQLite database connection.
 * @returns {void}
 */
export function createBaseTables(db: SqliteDatabase): void {
  for (const statement of CREATE_TABLES_SQL) {
    db.exec(statement);
  }
}

/**
 * Applies additive column migrations to databases created by older schema versions.
 *
 * Each column is added independently and tolerantly so a partially-migrated database
 * converges to the current shape without failing on columns that already exist.
 *
 * @param db - Open SQLite database connection.
 * @returns {void}
 */
export function migrateSchemaColumns(db: SqliteDatabase): void {
  // history_test_cases
  execIgnored(db, 'ALTER TABLE history_test_cases ADD COLUMN steps_json TEXT;');
  execIgnored(db, 'ALTER TABLE history_test_cases ADD COLUMN failed_attempts_json TEXT;');
  execIgnored(db, 'ALTER TABLE history_test_cases ADD COLUMN stdout_json TEXT;');
  execIgnored(db, 'ALTER TABLE history_test_cases ADD COLUMN stderr_json TEXT;');

  // history_runs
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN git_branch TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN git_commit TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN git_commit_full TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN run_flaky INTEGER DEFAULT 0;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN runner_version TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN runner TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs DROP COLUMN playwright_version;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN os_name TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN raw_test_run_name TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN executor_name TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN executor_email TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN config_warnings TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN system_notices TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN attachment_notices TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN project_id TEXT;');

  // history_meta (key/value store for derived identifiers such as project_id)
  db.exec(`
    CREATE TABLE IF NOT EXISTS history_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN execution_environment TEXT;');
  execIgnored(db, 'ALTER TABLE history_runs ADD COLUMN test_environment TEXT;');
  execIgnored(db, 'ALTER TABLE history_attachments ADD COLUMN project TEXT;');
}

/**
 * Creates analytics indexes and (re)creates the `history_view` summary view.
 *
 * Runs after column migrations so indexes can reference every current column. The view
 * is rebuilt with a LEFT JOIN so runs with zero recorded tests are still retained.
 *
 * @param db - Open SQLite database connection.
 * @returns {void}
 */
export function createIndexesAndView(db: SqliteDatabase): void {
  // Each index is created independently: a single failing statement is skipped
  // instead of aborting every later index creation.
  for (const statement of CREATE_INDEXES_STATEMENTS) {
    execIgnored(db, statement);
  }

  try {
    db.exec('DROP VIEW IF EXISTS history_view;');
    db.exec(CREATE_HISTORY_VIEW_SQL);
  } catch {
    /* ignore view creation errors */
  }
}

/**
 * Brings the database schema up to date: base tables, column migrations, indexes, view.
 *
 * @param db - Open SQLite database connection.
 * @returns {void}
 */
export function ensureSchema(db: SqliteDatabase): void {
  createBaseTables(db);
  migrateSchemaColumns(db);
  createIndexesAndView(db);
}
