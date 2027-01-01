import * as fs from 'fs';
import * as path from 'path';
import type {
  CoverageHistoryData,
  CoverageHistoryQueryOptions,
  CoverageReportPayload,
  CoverageRunFileReport,
  CoverageRunReport,
  HistoryData,
  HistoryQueryOptions,
  RemoteProjectSummary,
  ReportData,
} from '@zen-reports/zen-core';
import {
  queryCoverageHistory,
  queryRunCoverage,
  queryRunCoverageFile,
  saveCoverageInDb,
} from './coverage.js';
import { buildRunId } from '../../runHistory.js';
import type { WriteRunHistoryOptions } from '../../runHistoryWriter.js';
import { queryHistoryData } from './analytics.js';
import { cleanHistory as cleanHistoryIn, pruneRuns, vacuumDatabase } from './cleanup.js';
import type {
  CleanHistoryOptions,
  CleanHistoryResult,
  ConflictingRunDetail,
  SqliteDatabase,
  SqliteHistoryStoreOptions,
} from './types.js';
import { parseStringArray } from './coerce.js';
import { openDatabase } from './connection.js';
import { queryProjects, queryRuns } from './queries.js';
import { migrateLegacyRunsDir } from './jsonlMigration.js';
import { queryRunReport } from './runReport.js';
import { ensureSchema } from './schemaMigrations.js';
import {
  getOrPersistDerivedProjectId,
  insertRun,
  insertTestCasesAndAttachments,
  resolveUniqueRunId,
} from './write.js';
import type { HistoryStore } from '../HistoryStore.js';
import type { MigrationResult } from '../migration.js';

/**
 * SQLite-backed history store implementing the `HistoryStore` interface.
 *
 * Owns the database connection and lifecycle; all SQL concerns live in focused sibling modules
 * (`connection`, `schemaMigrations`, `write`, `queries`, `analytics`, `runReport`, `cleanup`,
 * `jsonlMigration`) so this class stays a thin orchestration facade.
 */
export class SqliteHistoryStore implements HistoryStore {
  readonly dbPath: string;
  readonly windowSize: number;
  readonly maxRuns: number;
  readonly busyTimeoutMs: number;
  readonly autoMigrate: boolean;
  private db: SqliteDatabase | null = null;

  /**
   * Creates a store bound to a database file path.
   *
   * @param options - Database path plus window, retention, busy-timeout, and auto-migrate settings.
   */
  constructor(options: SqliteHistoryStoreOptions) {
    this.dbPath = options.dbPath;
    this.windowSize = options.windowSize ?? 50;
    this.maxRuns = options.maxRuns ?? 1000;
    this.busyTimeoutMs = options.busyTimeoutMs ?? 5000;
    this.autoMigrate = options.autoMigrate ?? true;
  }

  /**
   * Initializes the SQLite database and executes relational schema migrations.
   *
   * Opens the connection, applies runtime pragmas, brings the schema up to date, and — when
   * `autoMigrate` is enabled — imports any adjacent legacy `runs/*.jsonl` directory.
   *
   * @returns {void} Resolves once the schema is ready for reads and writes.
   */
  async init(): Promise<void> {
    if (this.db) {
      return;
    }

    this.db = await openDatabase(this.dbPath, this.busyTimeoutMs);
    ensureSchema(this.db);

    if (this.autoMigrate) {
      const adjacentRunsDir = path.join(path.dirname(this.dbPath), 'runs');
      if (fs.existsSync(adjacentRunsDir)) {
        const result = this.migrateFromRunsDir(adjacentRunsDir);
        if (result.migratedRuns > 0) {
          console.log(
            `\n\x1b[36mℹ\x1b[0m Zen Reports: Successfully migrated ${result.migratedRuns} historical run(s) (${result.migratedTestCases} test executions) to SQLite (${path.relative(process.cwd(), this.dbPath) || this.dbPath}).`
          );
          console.log(
            `\x1b[33m💡\x1b[0m You may safely remove the legacy "${path.relative(process.cwd(), adjacentRunsDir) || adjacentRunsDir}" directory or run "npx zr history migrate --clean".\n`
          );
        }
      }
    }
  }

  /**
   * Persists a completed test run and all test case results.
   *
   * The run row, test cases, and attachments are written inside a single
   * `BEGIN IMMEDIATE` transaction, so a mid-run failure cannot leave an
   * orphaned `history_runs` row and concurrent shards serialize on the write
   * lock instead of colliding on the same `run_id`. Retention pruning runs
   * after the commit.
   *
   * @param options - Execution results and summary details (requires a non-empty `projectId`).
   * @returns Generated unique run ID.
   */
  async saveRun(options: WriteRunHistoryOptions): Promise<string> {
    const rawProjectId = options.projectId?.trim();
    if (!rawProjectId) {
      throw new Error('projectId is required for saveRun');
    }

    const db = await this.readyDb();

    const resolvedProjectId = options.isDerivedProjectId
      ? getOrPersistDerivedProjectId(db, rawProjectId)
      : rawProjectId;

    const baseRunId = buildRunId(options.startTime, options.testRunName, options.shard ?? null);

    let finalRunId: string;
    db.exec('BEGIN IMMEDIATE');
    try {
      finalRunId = resolveUniqueRunId(db, baseRunId);
      insertRun(db, options, resolvedProjectId, finalRunId);
      insertTestCasesAndAttachments(db, finalRunId, options.testCases);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    if (this.maxRuns > 0) {
      pruneRuns(db, this.maxRuns, this.dbPath, options.outputDir);
    }

    return finalRunId;
  }

  /**
   * Cleans historical runs from the database and removes their attachment files from disk.
   *
   * @param options - Cleanup criteria (all, recent, keep, runId, runIds, runName, dryRun, outputDir).
   * @returns Cleanup outcome with affected run IDs and deleted counts.
   */
  async cleanHistory(options: CleanHistoryOptions = {}): Promise<CleanHistoryResult> {
    const db = await this.readyDb();
    return cleanHistoryIn(db, this.dbPath, options);
  }

  /**
   * Directly repacks the database using VACUUM to reclaim disk space from the freelist.
   *
   * @returns {void}
   */
  async vacuum(): Promise<void> {
    const db = await this.readyDb();
    vacuumDatabase(db);
  }

  /**
   * Retrieves historical runs ordered by started_at DESC.
   *
   * @param limit - Optional maximum number of runs to return.
   * @returns List of run summary records.
   */
  async listRuns(limit?: number): Promise<ConflictingRunDetail[]> {
    const db = await this.readyDb();
    return queryRuns(db, limit);
  }

  /**
   * Lists projects that have recorded runs, newest activity first.
   *
   * @returns Per-project summaries with run counts and the latest run outcome.
   */
  async getProjects(): Promise<RemoteProjectSummary[]> {
    const db = await this.readyDb();
    return queryProjects(db);
  }

  /**
   * Generates aggregated historical data from the SQLite database.
   *
   * Unlike `RemoteHistoryStore`, this store does not fall back to a configured default `projectId`
   * when `options.filters` omits it; local queries remain unscoped unless an explicit
   * `projectId` is provided.
   *
   * @param options - Query options controlling window size, filters, per-section limits, and sections.
   * @returns Aggregated history dataset.
   */
  async getHistoryData(options: HistoryQueryOptions = {}): Promise<HistoryData> {
    const db = await this.readyDb();
    const windowSize = options.windowSize ?? this.windowSize;
    return queryHistoryData(db, windowSize, options.filters, options.limits, options.sections);
  }

  /**
   * Reconstructs full ReportData for a specific historical test run from SQLite.
   *
   * @param runId - The run identifier to look up.
   * @returns ReportData structure ready for dashboard hydration, or null if not found.
   */
  async getRunReport(runId: string): Promise<ReportData | null> {
    const db = await this.readyDb();
    return queryRunReport(db, runId);
  }

  /**
   * Persists or idempotently replaces coverage metrics and file details for a recorded run.
   *
   * @param runId - Existing run identifier in `history_runs`.
   * @param coverage - Canonical coverage report payload.
   * @returns Resolves once persisted inside a SQLite transaction.
   */
  async saveCoverage(runId: string, coverage: CoverageReportPayload): Promise<void> {
    const db = await this.readyDb();
    saveCoverageInDb(db, runId, coverage);
  }

  /**
   * Retrieves run-level and per-file coverage metrics from SQLite.
   *
   * @param runId - Run identifier to query.
   * @param options - Optional flags (`includeLines` defaults to `false`).
   * @returns Run coverage report or `null` when not found.
   */
  async getRunCoverage(
    runId: string,
    options: { includeLines?: boolean } = {}
  ): Promise<CoverageRunReport | null> {
    const db = await this.readyDb();
    return queryRunCoverage(db, runId, options.includeLines ?? false);
  }

  /**
   * Retrieves per-file coverage metrics and line hits from SQLite.
   *
   * @param runId - Run identifier to query.
   * @param filePath - POSIX relative file path.
   * @returns Per-file coverage detail or `null` when not found.
   */
  async getRunCoverageFile(runId: string, filePath: string): Promise<CoverageRunFileReport | null> {
    const db = await this.readyDb();
    return queryRunCoverageFile(db, runId, filePath);
  }

  /**
   * Queries historical per-run coverage summaries ordered oldest-first.
   *
   * @param options - Optional window size and filter criteria.
   * @returns `CoverageHistoryData` with oldest-first runs.
   */
  async getCoverageHistory(
    options: CoverageHistoryQueryOptions = {}
  ): Promise<CoverageHistoryData> {
    const db = await this.readyDb();
    const windowSize = options.windowSize ?? this.windowSize;
    return queryCoverageHistory(db, windowSize, options.filters);
  }

  /**
   * Returns the raw (non-derived) `system_notices` array persisted for a run, excluding any
   * aggregated attachment upload notices derived by `getRunReport`.
   *
   * Used by `uploadLocalRunsToRemote` so re-uploading a local run does not duplicate or carry
   * forward stale derived attachment notice strings.
   *
   * @param runId - The run identifier to look up.
   * @returns Persisted system notice strings, or undefined when absent.
   */
  async getRawSystemNotices(runId: string): Promise<string[] | undefined> {
    const db = await this.readyDb();
    const row = db
      .prepare('SELECT system_notices FROM history_runs WHERE run_id = ?')
      .get(runId) as { system_notices?: unknown } | undefined;
    return parseStringArray(row?.system_notices);
  }

  /**
   * Migrates historic test runs from individual JSONL files into the SQLite database.
   *
   * @param runsDir - Directory containing JSONL files.
   * @param deleteSourceFiles - If true, removes source JSONL files after a successful migration.
   * @returns Migration result counts and duration.
   */
  migrateFromRunsDir(runsDir: string, deleteSourceFiles = false): MigrationResult {
    const db = this.requireDb();
    return migrateLegacyRunsDir(db, runsDir, deleteSourceFiles);
  }

  /**
   * Closes the active database connection.
   *
   * @returns {void}
   */
  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  /**
   * Returns the open connection, throwing when the store has not been initialized.
   *
   * @returns The active SQLite database connection.
   */
  private requireDb(): SqliteDatabase {
    if (!this.db) {
      throw new Error('Database not initialized');
    }
    return this.db;
  }

  /**
   * Ensures the store is initialized and returns the open connection.
   *
   * @returns The active SQLite database connection.
   */
  private async readyDb(): Promise<SqliteDatabase> {
    await this.init();
    return this.requireDb();
  }
}
