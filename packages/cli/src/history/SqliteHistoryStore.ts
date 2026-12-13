import * as fs from 'fs';
import * as path from 'path';
import { buildRunId, deriveProjectId, normalizeRunner } from '../runHistory.js';
import { getExecutionEnvironment } from '../system.js';
import {
  buildSuitesFromCases,
  computePassRate,
  DEFAULT_TEST_ENVIRONMENT,
  normalizeHistoryFilters,
} from '@zen-reports/zen-core';
import type { WriteRunHistoryOptions } from '../runHistoryWriter.js';
import type {
  Attachment,
  HistoryData,
  HistoryFileRow,
  HistoryFilterOptions,
  HistoryFlakyRow,
  HistoryRegressionRow,
  HistoryRun,
  HistorySlowRow,
  HistoryTestRow,
  ReportData,
  RemoteProjectSummary,
  ResultSummary,
  TestRun,
} from '@zen-reports/zen-core';
import type { TestCase as TestCaseModel } from '@zen-reports/zen-core';
import type { HistoryStore } from './HistoryStore';
import { CREATE_HISTORY_VIEW_SQL, CREATE_INDEXES_SQL, CREATE_TABLES_SQL } from './schema';

interface SqliteStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  all<T = Record<string, unknown>>(...params: unknown[]): T[];
  get<T = Record<string, unknown>>(...params: unknown[]): T | undefined;
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

/**
 * Safely casts an unknown value to a string or null.
 *
 * @param val - The value to cast.
 * @returns The string value or null.
 */
function optString(val: unknown): string | null {
  return val !== null && val !== undefined ? String(val) : null;
}

/**
 * Safely casts an unknown value to a number or null.
 *
 * @param val - The value to cast.
 * @returns The numeric value or null.
 */
function optNumber(val: unknown): number | null {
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
function warnCorruptedLine(file: string, lineNum: number, err: unknown, runId?: string): void {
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
function parseStringArray(value: unknown): string[] | undefined {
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

import type { MigrationResult } from './migration';

export interface SqliteHistoryStoreOptions {
  /** Database file path. Defaults to `<outputDir>/history.db` */
  dbPath: string;
  /** Maximum number of historical runs embedded into the static HTML report. */
  windowSize?: number;
  /** Maximum runs to retain in SQLite (0 = unlimited). */
  maxRuns?: number;
  /** Milliseconds SQLite waits on a locked database before erroring. Defaults to 5000. */
  busyTimeoutMs?: number;
  /** Automatically migrate adjacent runs/*.jsonl on initialization. Defaults to true. */
  autoMigrate?: boolean;
}

export interface ConflictingRunDetail {
  run_id: string;
  run_name: string;
  started_at: string;
  git_branch: string | null;
  run_files: number;
  run_total: number;
  pass_rate: number | null;
}

export interface CleanHistoryOptions {
  /** If true, removes all historical runs and attached files. */
  all?: boolean;
  /** Delete the most recent N runs. */
  recent?: number;
  /** Keep only the latest N runs, deleting all older runs. */
  keep?: number;
  /** Delete specific runs by IDs. */
  runIds?: string[];
  /** Delete a specific run by ID. */
  runId?: string;
  /** Delete run by run name (if multiple runs share this name, cleanHistory will throw or require runId). */
  runName?: string;
  /** If true, returns the runs and attachments that would be cleaned without modifying anything. */
  dryRun?: boolean;
  /** Optional output directory to resolve attachment file paths. Defaults to database directory. */
  outputDir?: string;
  /** Explicitly control whether to run VACUUM. If omitted, full VACUUM is run only on bulk cleanups (>= 10 runs or all=true). */
  vacuum?: boolean;
}

export interface CleanHistoryResult {
  /** Run IDs that were deleted (or would be deleted in dryRun). */
  deletedRunIds: string[];
  /** Number of test case executions deleted. */
  deletedTestCases: number;
  /** Number of attachment files deleted from disk. */
  deletedAttachments: number;
  /** Whether the operation was a dry run. */
  dryRun: boolean;
  /** Whether a full VACUUM was executed. */
  vacuumed: boolean;
}

/** Row shape returned by the `getProjects` ranking query. */
interface ProjectSummaryRow {
  project_id: string;
  project_name: string;
  run_count: number;
  last_run_at: string;
  run_passed: number;
  run_flaky: number;
  run_failed: number;
  run_timed_out: number;
  run_interrupted: number;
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
function deriveRunStatus(row: ProjectSummaryRow): 'failed' | 'passed' | 'skipped' {
  if (row.run_failed > 0 || row.run_timed_out > 0 || row.run_interrupted > 0) {
    return 'failed';
  }
  if (row.run_passed > 0 || row.run_flaky > 0) {
    return 'passed';
  }
  return 'skipped';
}

/**
 * SQLite implementation of `HistoryStore`.
 * Uses Node's built-in `node:sqlite` (Node >= 22.5.0) or dynamic fallback
 * to persist and query execution history in a single indexed binary file.
 */
export class SqliteHistoryStore implements HistoryStore {
  readonly dbPath: string;
  readonly windowSize: number;
  readonly maxRuns: number;
  readonly busyTimeoutMs: number;
  readonly autoMigrate: boolean;
  private db: SqliteDatabase | null = null;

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
   * Columns introduced after a database was first created are added one at a time, each wrapped so
   * an existing column is ignored.
   *
   * @returns {void} Resolves once the schema is ready for reads and writes.
   */
  async init(): Promise<void> {
    if (this.db) {
      return;
    }

    const dir = path.dirname(this.dbPath);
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
        'node:sqlite is not available. Please ensure you are running on Node.js >= 22.5.0'
      );
    }

    this.db = new DatabaseSyncConstructor(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA cache_size = -64000;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    // Wait on locked databases (e.g., a concurrent dev server or reporter) instead of
    // failing immediately with "database is locked".
    this.db.exec(`PRAGMA busy_timeout = ${this.busyTimeoutMs};`);

    // 1. Create base tables
    for (const statement of CREATE_TABLES_SQL) {
      this.db.exec(statement);
    }

    // 2. Auto-migrate schema: add missing columns from older databases
    try {
      this.db.exec('ALTER TABLE history_test_cases ADD COLUMN steps_json TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_test_cases ADD COLUMN failed_attempts_json TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_test_cases ADD COLUMN stdout_json TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_test_cases ADD COLUMN stderr_json TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN git_branch TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN git_commit TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN git_commit_full TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN run_flaky INTEGER DEFAULT 0;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN runner_version TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN runner TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs DROP COLUMN playwright_version;');
    } catch {
      /* column does not exist */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN os_name TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN raw_test_run_name TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN executor_name TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN executor_email TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN config_warnings TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN system_notices TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN project_id TEXT;');
    } catch {
      /* column already exists */
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS history_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN execution_environment TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_runs ADD COLUMN test_environment TEXT;');
    } catch {
      /* column already exists */
    }
    try {
      this.db.exec('ALTER TABLE history_attachments ADD COLUMN project TEXT;');
    } catch {
      /* column already exists */
    }

    // 3. Create indexes (now guaranteed to have all table columns available)
    try {
      this.db.exec(CREATE_INDEXES_SQL);
    } catch {
      /* ignore index creation errors */
    }

    // 4. Ensure history_view uses LEFT JOIN so runs with 0 tests are retained
    try {
      this.db.exec('DROP VIEW IF EXISTS history_view;');
      this.db.exec(CREATE_HISTORY_VIEW_SQL);
    } catch {
      /* ignore view creation errors */
    }

    if (this.autoMigrate) {
      const adjacentRunsDir = path.join(dir, 'runs');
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
   * Returns the persisted derived `project_id` from `history_meta` if one exists,
   * otherwise persists `candidateId` and returns it so subsequent renames do not drift.
   *
   * @param candidateId - The newly derived project identifier.
   * @returns The canonical derived project identifier for this database.
   */
  private getOrPersistDerivedProjectId(candidateId: string): string {
    if (!this.db) return candidateId;
    const existing = this.db
      .prepare("SELECT value FROM history_meta WHERE key = 'project_id'")
      .get() as { value: string } | undefined;
    if (existing?.value) {
      return existing.value;
    }
    this.db
      .prepare("INSERT OR IGNORE INTO history_meta (key, value) VALUES ('project_id', ?)")
      .run(candidateId);
    return candidateId;
  }

  /**
   * Persists a completed test run and all test case results.
   *
   * @param options - Execution results and summary details (requires a non-empty `projectId`).
   * @returns Generated unique run ID.
   */
  async saveRun(options: WriteRunHistoryOptions): Promise<string> {
    const rawProjectId = options.projectId?.trim();
    if (!rawProjectId) {
      throw new Error('projectId is required for saveRun');
    }
    await this.init();
    const resolvedProjectId = options.isDerivedProjectId
      ? this.getOrPersistDerivedProjectId(rawProjectId)
      : rawProjectId;

    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const baseRunId = buildRunId(options.startTime, options.testRunName, options.shard ?? null);
    let finalRunId = baseRunId;
    let suffix = 2;

    const checkStmt = this.db.prepare('SELECT 1 FROM history_runs WHERE run_id = ?');

    while (checkStmt.get(finalRunId)) {
      finalRunId = `${baseRunId}-${suffix}`;
      suffix += 1;
    }

    const summary = options.summary;
    const stepCategories = options.stepCategories;

    const insertRunStmt = this.db.prepare(`
      INSERT INTO history_runs (
        run_id, run_name, raw_test_run_name, executor_name, executor_email, project_id, project_name, started_at, ended_at,
        run_duration_ms, run_sequential_duration_ms, run_total,
        run_passed, run_flaky, run_failed, run_skipped, run_timed_out, run_interrupted,
        run_workers, run_projects, step_assertions, step_actions,
        step_network, step_hooks, step_waits, step_others,
        git_branch, git_commit, git_commit_full,
        runner_version, runner, os_name, execution_environment, test_environment,
        config_warnings, system_notices
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?
      )
    `);

    insertRunStmt.run(
      finalRunId,
      options.testRunName,
      options.rawTestRunName ?? null,
      options.executorName ?? null,
      options.executorEmail ?? null,
      resolvedProjectId,
      options.projectName,
      summary.startTime,
      options.endedAt,
      summary.duration ?? 0,
      summary.totalSequentialDuration ?? null,
      summary.total,
      summary.passed,
      summary.flaky ?? 0,
      summary.failed,
      summary.skipped,
      summary.timedOut,
      summary.interrupted ?? 0,
      summary.workers ?? null,
      summary.numberOfProjects,
      stepCategories?.assertions ?? 0,
      stepCategories?.actions ?? 0,
      stepCategories?.network ?? 0,
      stepCategories?.hooks ?? 0,
      stepCategories?.waits ?? 0,
      stepCategories?.others ?? 0,
      summary.gitBranch ?? null,
      summary.gitCommit ?? null,
      summary.gitCommitFull ?? null,
      summary.playwrightVersion ?? summary.vitestVersion ?? null,
      options.runner ?? null,
      summary.osName ?? null,
      options.executionEnvironment ?? getExecutionEnvironment(),
      options.testEnvironment ?? process.env.ZEN_REPORTER_ENV?.trim() ?? DEFAULT_TEST_ENVIRONMENT,
      options.configWarnings ? JSON.stringify(options.configWarnings) : null,
      options.systemNotices ? JSON.stringify(options.systemNotices) : null
    );

    if (options.testCases.length > 0) {
      const insertTestStmt = this.db.prepare(`
        INSERT INTO history_test_cases (
          run_id, file, suite, title, project, status,
          duration_ms, attempts, failed_attempts, passed_on_retry,
          error_message, error_stack, error_file, error_line, tags,
          steps_json, failed_attempts_json, stdout_json, stderr_json
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?
        )
      `);

      const insertAttachmentStmt = this.db.prepare(`
        INSERT INTO history_attachments (
          run_id, test_file, test_title, test_status, project,
          name, content_type, file_path, body_text
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?
        )
      `);

      for (const tc of options.testCases) {
        this.insertTestCase(insertTestStmt, finalRunId, tc);
        this.insertAttachments(insertAttachmentStmt, finalRunId, tc);
      }
    }

    if (this.maxRuns > 0) {
      this.pruneRuns(this.maxRuns, options.outputDir);
    }

    return finalRunId;
  }

  private insertTestCase(stmt: SqliteStatement, runId: string, tc: TestCaseModel): void {
    const suite = (tc.describePath?.length ? tc.describePath.join(' > ') : tc.parent) || '';
    const attempts = tc.attempts ?? 1;
    const failedAttempts = tc.failedAttempts?.length ?? 0;
    const passedOnRetry = attempts > 1 && tc.status === 'passed' ? 1 : 0;
    const errorMessage = tc.errors?.[0]?.message ?? null;
    const errorStack = tc.errors?.[0]?.stack ?? null;
    const errorFile = tc.errors?.[0]?.location?.file ?? null;
    const errorLine = tc.errors?.[0]?.location?.line ?? null;
    const tagsJson = tc.tags && tc.tags.length > 0 ? JSON.stringify(tc.tags) : null;
    const stepsJson = tc.steps && tc.steps.length > 0 ? JSON.stringify(tc.steps) : null;
    const failedAttemptsJson =
      tc.failedAttempts && tc.failedAttempts.length > 0 ? JSON.stringify(tc.failedAttempts) : null;
    const stdoutJson = tc.stdout && tc.stdout.length > 0 ? JSON.stringify(tc.stdout) : null;
    const stderrJson = tc.stderr && tc.stderr.length > 0 ? JSON.stringify(tc.stderr) : null;

    stmt.run(
      runId,
      tc.fileName,
      suite,
      tc.title,
      tc.project,
      tc.status,
      Math.round(tc.duration),
      attempts,
      failedAttempts,
      passedOnRetry,
      errorMessage,
      errorStack,
      errorFile,
      errorLine,
      tagsJson,
      stepsJson,
      failedAttemptsJson,
      stdoutJson,
      stderrJson
    );
  }

  private insertAttachments(stmt: SqliteStatement, runId: string, tc: TestCaseModel): void {
    const allAttachments: {
      name: string;
      contentType?: string;
      path?: string | null;
      body?: string | null;
    }[] = [];

    if (tc.attachments && tc.attachments.length > 0) {
      allAttachments.push(...tc.attachments);
    }

    if (tc.failedAttempts && tc.failedAttempts.length > 0) {
      for (const fa of tc.failedAttempts) {
        if (fa.attachments && fa.attachments.length > 0) {
          allAttachments.push(...fa.attachments);
        }
      }
    }

    // De-duplicate attachments in the same test case by file path or name
    const seen = new Set<string>();
    for (const att of allAttachments) {
      const key = `${att.path || ''}|${att.name}|${att.contentType || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const filePath = att.path || '';
      // Body text snippet: store truncated string up to 64KB if available
      let bodyText: string | null = null;
      if (att.body) {
        bodyText = att.body.length > 65536 ? att.body.slice(0, 65536) : att.body;
      }

      stmt.run(
        runId,
        tc.fileName,
        tc.title,
        tc.status,
        tc.project || null,
        att.name || 'attachment',
        att.contentType || null,
        filePath,
        bodyText
      );
    }
  }

  /**
   * Cleans historical runs from the SQLite database and removes corresponding attachment files from disk.
   *
   * @param options - Cleanup criteria (all, recent, keep, runId, dryRun, outputDir).
   * @returns Cleanup outcome with list of affected run IDs, deleted test case counts, and deleted attachment counts.
   */
  async cleanHistory(options: CleanHistoryOptions = {}): Promise<CleanHistoryResult> {
    await this.init();

    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const {
      all,
      recent,
      keep,
      runId,
      runIds,
      runName,
      dryRun = false,
      outputDir,
      vacuum: userVacuum,
    } = options;

    let targetRuns: { run_id: string }[];

    if (all) {
      targetRuns = this.db
        .prepare('SELECT run_id FROM history_runs ORDER BY started_at ASC')
        .all() as {
        run_id: string;
      }[];
    } else if (Array.isArray(runIds) && runIds.length > 0) {
      const placeholders = runIds.map(() => '?').join(',');
      targetRuns = this.db
        .prepare(
          `SELECT run_id FROM history_runs WHERE run_id IN (${placeholders}) ORDER BY started_at ASC`
        )
        .all(...runIds) as { run_id: string }[];
    } else if (typeof recent === 'number' && recent > 0) {
      targetRuns = this.db
        .prepare('SELECT run_id FROM history_runs ORDER BY started_at DESC LIMIT ?')
        .all(recent) as { run_id: string }[];
    } else if (typeof keep === 'number' && keep >= 0) {
      targetRuns = this.db
        .prepare(
          `SELECT run_id FROM history_runs
           WHERE run_id NOT IN (
             SELECT run_id FROM history_runs ORDER BY started_at DESC LIMIT ?
           )
           ORDER BY started_at ASC`
        )
        .all(keep) as { run_id: string }[];
    } else if (runId) {
      targetRuns = this.db
        .prepare('SELECT run_id FROM history_runs WHERE run_id = ?')
        .all(runId) as { run_id: string }[];
    } else if (runName) {
      const rawMatches = this.db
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
           GROUP BY r.run_id, r.run_name, r.started_at, r.git_branch, r.run_total, r.run_passed, r.run_flaky, r.run_failed, r.run_skipped, r.run_timed_out, r.run_interrupted
           ORDER BY r.started_at ASC`
        )
        .all<{
          run_id: string;
          run_name: string;
          started_at: string;
          git_branch: string | null;
          executor_name: string | null;
          executor_email: string | null;
          run_files: number;
          run_total: number;
          run_passed: number;
          run_flaky: number;
          run_failed: number;
          run_skipped: number;
          run_timed_out: number;
          run_interrupted: number;
        }>(runName);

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

    if (targetRuns.length === 0) {
      return {
        deletedRunIds: [],
        deletedTestCases: 0,
        deletedAttachments: 0,
        dryRun,
        vacuumed: false,
      };
    }

    const targetRunIds = targetRuns.map((r) => r.run_id);
    const placeholders = targetRunIds.map(() => '?').join(',');

    // Count test cases associated with target runs
    const testCasesCountRow = this.db
      .prepare(`SELECT count(*) as count FROM history_test_cases WHERE run_id IN (${placeholders})`)
      .get(...targetRunIds) as { count?: number } | undefined;
    const deletedTestCases = Number(testCasesCountRow?.count || 0);

    // Retrieve all attachment file paths for deletion
    const attachmentsToPrune = this.db
      .prepare(`SELECT file_path FROM history_attachments WHERE run_id IN (${placeholders})`)
      .all(...targetRunIds) as { file_path: string }[];

    const baseDir = outputDir ? path.resolve(process.cwd(), outputDir) : path.dirname(this.dbPath);

    let deletedAttachments = 0;
    let didVacuum = false;

    if (!dryRun) {
      // Execute DB deletion inside a transaction
      this.db.exec('BEGIN TRANSACTION;');
      try {
        this.db
          .prepare(`DELETE FROM history_runs WHERE run_id IN (${placeholders})`)
          .run(...targetRunIds);

        this.db.exec('COMMIT;');
      } catch (err) {
        this.db.exec('ROLLBACK;');
        throw err;
      }

      // Reclaim deleted space:
      // Run full VACUUM only if explicitly requested, or for bulk cleanups (>= 10 runs or all=true)
      const shouldVacuum = userVacuum !== undefined ? userVacuum : all || targetRunIds.length >= 10;
      if (shouldVacuum) {
        try {
          this.db.exec('VACUUM;');
          didVacuum = true;
        } catch {
          /* ignore vacuum error if locked */
        }
      }

      // Clean up physical attachment files
      for (const item of attachmentsToPrune) {
        if (!item.file_path) continue;
        const cleanPath = item.file_path.replace(/^\.[/\\]/, '');
        const fullPath = path.resolve(baseDir, cleanPath);
        if (fs.existsSync(fullPath)) {
          try {
            fs.unlinkSync(fullPath);
            deletedAttachments++;
          } catch {
            /* ignore deletion errors */
          }
        }
      }
    } else {
      // In dry run, count existing files that would be removed
      for (const item of attachmentsToPrune) {
        if (!item.file_path) continue;
        const cleanPath = item.file_path.replace(/^\.[/\\]/, '');
        const fullPath = path.resolve(baseDir, cleanPath);
        if (fs.existsSync(fullPath)) {
          deletedAttachments++;
        }
      }
    }

    return {
      deletedRunIds: targetRunIds,
      deletedTestCases,
      deletedAttachments,
      dryRun,
      vacuumed: didVacuum,
    };
  }

  private pruneRuns(limit: number, outputDir?: string): void {
    if (!this.db) return;

    // First find run_ids that will be deleted
    const oldRuns = this.db
      .prepare(
        `SELECT run_id FROM history_runs
         WHERE run_id NOT IN (
           SELECT run_id FROM history_runs ORDER BY started_at DESC LIMIT ?
         )`
      )
      .all(limit) as { run_id: string }[];

    if (oldRuns.length === 0) return;

    const oldRunIds = oldRuns.map((r) => r.run_id);
    const placeholders = oldRunIds.map(() => '?').join(',');

    // Find all attachment paths for these runs to delete files from disk
    const attachmentsToPrune = this.db
      .prepare(`SELECT file_path FROM history_attachments WHERE run_id IN (${placeholders})`)
      .all(...oldRunIds) as { file_path: string }[];

    // Delete records from database (history_runs cascade deletes test cases and attachments)
    this.db.prepare(`DELETE FROM history_runs WHERE run_id IN (${placeholders})`).run(...oldRunIds);

    // Clean up physical attachment files on disk
    if (attachmentsToPrune.length > 0) {
      const baseDir = outputDir
        ? path.resolve(process.cwd(), outputDir)
        : path.dirname(this.dbPath);

      for (const item of attachmentsToPrune) {
        if (!item.file_path) continue;
        // Attachment paths are typically "./attachments/filename" or "attachments/filename"
        const cleanPath = item.file_path.replace(/^\.[/\\]/, '');
        const fullPath = path.resolve(baseDir, cleanPath);
        if (fs.existsSync(fullPath)) {
          try {
            fs.unlinkSync(fullPath);
          } catch {
            /* ignore deletion errors */
          }
        }
      }
    }
  }

  /**
   * Directly repacks the database using VACUUM to reclaim disk space from the freelist.
   */
  async vacuum(): Promise<void> {
    await this.init();

    if (!this.db) {
      throw new Error('Database not initialized');
    }

    this.db.exec('VACUUM;');
  }

  /**
   * Retrieves all historical runs ordered by started_at DESC.
   *
   * @param limit - Optional maximum number of runs to return.
   * @returns List of run summary records.
   */
  async listRuns(limit?: number): Promise<ConflictingRunDetail[]> {
    await this.init();

    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const sql = `
      SELECT
        r.run_id,
        r.run_name,
        r.started_at,
        r.git_branch,
        r.executor_name,
        r.executor_email,
        (SELECT count(DISTINCT file) FROM history_test_cases WHERE run_id = r.run_id) AS run_files,
        r.run_total,
        r.run_passed,
        r.run_failed,
        r.run_skipped,
        r.run_timed_out,
        r.run_interrupted
      FROM history_runs r
      ORDER BY r.started_at DESC
      ${typeof limit === 'number' && limit > 0 ? `LIMIT ${limit}` : ''}
    `;

    const rawRuns = this.db.prepare(sql).all<{
      run_id: string;
      run_name: string;
      started_at: string;
      git_branch: string | null;
      executor_name: string | null;
      executor_email: string | null;
      run_files: number;
      run_total: number;
      run_passed: number;
      run_failed: number;
      run_skipped: number;
      run_timed_out: number;
      run_interrupted: number;
    }>();

    return rawRuns.map((r) => ({
      run_id: r.run_id,
      run_name: r.run_name,
      started_at: r.started_at,
      git_branch: r.git_branch,
      executor_name: r.executor_name,
      executor_email: r.executor_email,
      run_files: r.run_files,
      run_total: r.run_total,
      pass_rate:
        r.run_total > 0
          ? computePassRate({
              total: r.run_total,
              passed: r.run_passed,
              failed: r.run_failed,
              skipped: r.run_skipped,
              timedOut: r.run_timed_out,
              interrupted: r.run_interrupted,
            })
          : 0,
    }));
  }

  /**
   * Lists projects that have recorded runs, newest activity first.
   *
   * Mirrors the remote `GET /api/v1/projects` contract so callers can discover projects
   * identically whether history is stored locally or remotely.
   *
   * @returns Per-project summaries with run counts and the latest run outcome.
   */
  async getProjects(): Promise<RemoteProjectSummary[]> {
    await this.init();

    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const rows = this.db
      .prepare(
        `
        WITH ranked AS (
          SELECT
            COALESCE(r.project_id, '') AS project_id,
            COALESCE(r.project_name, '') AS project_name,
            r.started_at AS last_run_at,
            r.run_passed,
            COALESCE(r.run_flaky, 0) AS run_flaky,
            r.run_failed,
            r.run_timed_out,
            r.run_interrupted,
            ROW_NUMBER() OVER (
              PARTITION BY COALESCE(r.project_id, '') ORDER BY r.started_at DESC
            ) AS rn,
            COUNT(*) OVER (PARTITION BY COALESCE(r.project_id, '')) AS run_count
          FROM history_runs r
        )
        SELECT
          project_id, project_name, run_count, last_run_at,
          run_passed, run_flaky, run_failed, run_timed_out, run_interrupted
        FROM ranked
        WHERE rn = 1
        ORDER BY last_run_at DESC
      `
      )
      .all<ProjectSummaryRow>();

    return rows.map((row) => ({
      projectId: row.project_id,
      projectName: row.project_name,
      runCount: Number(row.run_count) || 0,
      lastRunAt: row.last_run_at,
      lastRunStatus: deriveRunStatus(row),
    }));
  }

  /**
   * Generates aggregated historical data from the SQLite database.
   *
   * Unlike `RemoteHistoryStore`, `SqliteHistoryStore` does not fall back to a configured
   * default `projectId` when `projectIdOrFilters` omits `projectId`; local queries remain
   * unscoped unless an explicit `projectId` is provided.
   *
   * @param windowSize - Maximum number of recent runs in the shared window; the runs list and every analytics section (flaky, slowest, regressions, files, tests, project trends) are limited to it.
   * @param projectIdOrFilters - Optional project ID string or filter options. All sections (runs, flaky, regressions, slowest, files, tests, project trends) are scoped to the matching runs.
   * @returns Aggregated history dataset.
   */
  async getHistoryData(
    windowSize = this.windowSize,
    projectIdOrFilters?: string | HistoryFilterOptions
  ): Promise<HistoryData> {
    await this.init();

    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const filters = normalizeHistoryFilters(projectIdOrFilters);
    const whereClauses: string[] = [];
    const whereParams: Array<string | number> = [];

    if (filters.projectId) {
      whereClauses.push('r.project_id = ?');
      whereParams.push(filters.projectId);
    }
    if (filters.executionEnvironment) {
      whereClauses.push('r.execution_environment = ?');
      whereParams.push(filters.executionEnvironment);
    }
    if (filters.testEnvironment) {
      whereClauses.push('r.test_environment = ?');
      whereParams.push(filters.testEnvironment);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    // The runs query and every analytics CTE below share this WHERE clause, so
    // filtered insights never mix runs from other projects or environments.

    const runsStmt = this.db.prepare(`
      SELECT * FROM (
        SELECT
          r.run_id, r.run_name, r.started_at, r.run_duration_ms,
          r.run_sequential_duration_ms, r.run_workers,
          (SELECT count(DISTINCT file) FROM history_test_cases WHERE run_id = r.run_id) AS run_files,
          r.run_total, r.run_passed, coalesce(r.run_flaky, 0) AS run_flaky, r.run_failed, r.run_skipped, r.run_timed_out, r.run_interrupted,
          round(100.0 * (r.run_passed + coalesce(r.run_flaky, 0)) / nullif(r.run_total, 0), 1) AS pass_rate,
          r.step_assertions, r.step_actions, r.step_network, r.step_hooks, r.step_waits, r.step_others,
          r.git_branch,
          r.executor_name,
          r.executor_email, r.git_commit, r.git_commit_full,
          r.runner_version, r.runner, r.os_name,
          r.execution_environment, r.test_environment
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      ORDER BY started_at ASC
    `);

    const rawRuns = runsStmt.all(...whereParams, windowSize) as unknown as (Record<
      string,
      unknown
    > & {
      run_files: number;
      step_assertions: number;
      step_actions: number;
      step_network: number;
      step_hooks: number;
      step_waits: number;
      step_others: number;
    })[];

    const runs: HistoryRun[] = rawRuns.map((r) => {
      const hasStepCategories =
        (r.step_assertions || 0) +
          (r.step_actions || 0) +
          (r.step_network || 0) +
          (r.step_hooks || 0) +
          (r.step_waits || 0) +
          (r.step_others || 0) >
        0;

      return {
        run_id: String(r.run_id),
        run_name: String(r.run_name),
        started_at: String(r.started_at),
        run_duration_ms: Number(r.run_duration_ms),
        run_sequential_duration_ms:
          r.run_sequential_duration_ms !== null ? Number(r.run_sequential_duration_ms) : null,
        run_workers: r.run_workers !== null ? Number(r.run_workers) : undefined,
        run_files: Number(r.run_files || 0),
        run_total: Number(r.run_total),
        run_passed: Number(r.run_passed),
        run_flaky: Number(r.run_flaky || 0),
        run_failed: Number(r.run_failed),
        run_skipped: Number(r.run_skipped),
        run_timed_out: Number(r.run_timed_out),
        run_interrupted: Number(r.run_interrupted),
        pass_rate: r.pass_rate !== null ? Number(r.pass_rate) : null,
        git_branch: r.git_branch ? String(r.git_branch) : undefined,
        executor_name: r.executor_name ? String(r.executor_name) : undefined,
        executor_email: r.executor_email ? String(r.executor_email) : undefined,
        git_commit: r.git_commit ? String(r.git_commit) : undefined,
        git_commit_full: r.git_commit_full ? String(r.git_commit_full) : undefined,
        runner_version: r.runner_version ? String(r.runner_version) : undefined,
        runner: r.runner ? String(r.runner) : undefined,
        os_name: r.os_name ? String(r.os_name) : undefined,
        execution_environment: r.execution_environment
          ? String(r.execution_environment)
          : undefined,
        test_environment: r.test_environment ? String(r.test_environment) : undefined,
        step_categories: hasStepCategories
          ? {
              assertions: Number(r.step_assertions || 0),
              actions: Number(r.step_actions || 0),
              network: Number(r.step_network || 0),
              hooks: Number(r.step_hooks || 0),
              waits: Number(r.step_waits || 0),
              others: Number(r.step_others || 0),
            }
          : undefined,
      };
    });

    const flakyStmt = this.db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        t.suite, t.file, t.title, t.project,
        count(CASE WHEN t.status IN ('failed', 'timedOut') THEN 1 END) AS failed_runs,
        count(CASE WHEN t.status = 'passed' THEN 1 END) AS passed_runs,
        sum(t.passed_on_retry) AS recovered_by_retry,
        count(*) AS total_runs,
        max(CASE WHEN t.status IN ('failed', 'timedOut') OR t.passed_on_retry > 0 THEN r.started_at END) AS last_flaky_at,
        max(r.started_at) AS last_seen_at
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      GROUP BY t.suite, t.file, t.title, t.project
      HAVING (failed_runs > 0 AND passed_runs > 0) OR sum(t.passed_on_retry) > 0
      ORDER BY failed_runs DESC, passed_runs DESC
      LIMIT 100
    `);
    const flaky = flakyStmt.all<HistoryFlakyRow>(...whereParams, windowSize) || [];

    const slowestStmt = this.db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        t.suite, t.file, t.title, t.project,
        round(avg(t.duration_ms), 1) AS avg_duration_ms,
        max(t.duration_ms) AS max_duration_ms,
        (
          SELECT t2.duration_ms
          FROM history_test_cases t2
          JOIN recent_runs r2 ON t2.run_id = r2.run_id
          WHERE t2.suite = t.suite
            AND t2.file = t.file
            AND t2.title = t.title
            AND t2.project = t.project
            AND t2.duration_ms IS NOT NULL
          ORDER BY r2.started_at DESC
          LIMIT 1
        ) AS last_duration_ms,
        max(r.started_at) AS last_run_at,
        (
          SELECT t2.status
          FROM history_test_cases t2
          JOIN recent_runs r2 ON t2.run_id = r2.run_id
          WHERE t2.suite = t.suite
            AND t2.file = t.file
            AND t2.title = t.title
            AND t2.project = t.project
          ORDER BY r2.started_at DESC
          LIMIT 1
        ) AS last_run_status,
        count(*) AS runs
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      GROUP BY t.suite, t.file, t.title, t.project
      ORDER BY avg(t.duration_ms) DESC
      LIMIT 20
    `);
    const slowest = slowestStmt.all<HistorySlowRow>(...whereParams, windowSize) || [];

    const regressionsStmt = this.db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.run_name, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      ),
      run_tests AS (
        SELECT
          r.run_id,
          r.run_name,
          t.suite,
          t.file,
          t.title,
          t.project,
          r.started_at,
          CASE
            WHEN count(CASE WHEN t.status = 'failed' THEN 1 END) > 0 THEN 'failed'
            WHEN count(CASE WHEN t.status = 'timedOut' THEN 1 END) > 0 THEN 'timedOut'
            WHEN count(CASE WHEN t.status = 'interrupted' THEN 1 END) > 0 THEN 'interrupted'
            WHEN count(CASE WHEN t.status = 'skipped' THEN 1 END) > 0 THEN 'skipped'
            ELSE 'passed'
          END AS status
        FROM history_test_cases t
        JOIN recent_runs r ON t.run_id = r.run_id
        GROUP BY r.run_id, r.run_name, t.suite, t.file, t.title, t.project, r.started_at
      ),
      ordered AS (
        SELECT
          run_id, run_name, started_at, suite, file, title, project, status,
          row_number() OVER (PARTITION BY suite, file, title, project ORDER BY started_at, run_id) AS seq
        FROM run_tests
      ),
      regressions AS (
        SELECT
          b.run_name AS regressed_in,
          b.started_at AS regressed_at,
          b.suite, b.file, b.title, b.project
        FROM ordered b
        JOIN ordered a ON a.suite = b.suite AND a.file = b.file AND a.title = b.title AND a.project = b.project AND b.seq = a.seq + 1
        WHERE a.status = 'passed' AND b.status IN ('failed', 'timedOut', 'interrupted')
      ),
      latest AS (
        SELECT
          run_id, run_name, started_at, status, suite, file, title, project,
          row_number() OVER (PARTITION BY suite, file, title, project ORDER BY started_at DESC, run_id DESC) AS rn
        FROM run_tests
      )
      SELECT
        r.suite, r.file, r.title, r.project, r.regressed_in, r.regressed_at,
        l.status AS last_status, l.started_at AS last_run_at
      FROM (
        SELECT r.*, row_number() OVER (PARTITION BY suite, file, title, project ORDER BY regressed_at DESC) AS rn
        FROM regressions r
      ) r
      JOIN latest l ON l.suite = r.suite AND l.file = r.file AND l.title = r.title AND l.project = r.project AND l.rn = 1
      WHERE r.rn = 1
      ORDER BY l.started_at DESC
    `);
    const regressions = regressionsStmt.all<HistoryRegressionRow>(...whereParams, windowSize) || [];

    const filesStmt = this.db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        t.run_id,
        r.started_at,
        t.file,
        count(*) AS total,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) = 0 THEN 1 END) AS passed,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) > 0 THEN 1 END) AS flaky,
        count(CASE WHEN t.status = 'failed' THEN 1 END) AS failed,
        count(CASE WHEN t.status = 'timedOut' THEN 1 END) AS timed_out,
        count(CASE WHEN t.status = 'interrupted' THEN 1 END) AS interrupted,
        count(CASE WHEN t.status = 'skipped' THEN 1 END) AS skipped
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      WHERE t.file IS NOT NULL AND t.file != ''
      GROUP BY t.run_id, r.started_at, t.file
      ORDER BY r.started_at ASC, t.file ASC
    `);
    const files = filesStmt.all<HistoryFileRow>(...whereParams, windowSize) || [];

    const testsStmt = this.db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        t.run_id,
        r.started_at,
        t.suite,
        t.file,
        t.title,
        t.project,
        count(*) AS total,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) = 0 THEN 1 END) AS passed,
        count(CASE WHEN t.status = 'passed' AND coalesce(t.passed_on_retry, 0) > 0 THEN 1 END) AS flaky,
        count(CASE WHEN t.status = 'failed' THEN 1 END) AS failed,
        count(CASE WHEN t.status = 'timedOut' THEN 1 END) AS timed_out,
        count(CASE WHEN t.status = 'interrupted' THEN 1 END) AS interrupted,
        count(CASE WHEN t.status = 'skipped' THEN 1 END) AS skipped,
        round(avg(t.duration_ms), 1) AS avg_duration_ms
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      WHERE t.title IS NOT NULL AND t.title != ''
      GROUP BY t.run_id, r.started_at, t.suite, t.file, t.title, t.project
      ORDER BY r.started_at ASC, t.file ASC, t.title ASC
    `);
    const tests = testsStmt.all<HistoryTestRow>(...whereParams, windowSize) || [];

    const projectTrendsStmt = this.db.prepare(`
      WITH recent_runs AS (
        SELECT r.run_id, r.started_at
        FROM history_runs r
        ${whereSql}
        ORDER BY r.started_at DESC
        LIMIT ?
      )
      SELECT
        t.run_id,
        r.started_at,
        t.project,
        round(sum(t.duration_ms) / 1000.0, 2) AS duration_sec
      FROM history_test_cases t
      JOIN recent_runs r ON t.run_id = r.run_id
      WHERE t.project IS NOT NULL AND t.project != ''
      GROUP BY t.run_id, r.started_at, t.project
      ORDER BY r.started_at ASC
    `);
    const projectDurationsRows = projectTrendsStmt.all(...whereParams, windowSize) as {
      run_id: string;
      project: string;
      duration_sec: number;
    }[];

    const projectDurationsByRun: Record<string, Record<string, number>> = {};
    for (const row of projectDurationsRows) {
      if (!projectDurationsByRun[row.run_id]) {
        projectDurationsByRun[row.run_id] = {};
      }
      projectDurationsByRun[row.run_id][row.project] = row.duration_sec;
    }

    for (const run of runs) {
      if (projectDurationsByRun[run.run_id]) {
        run.project_durations = projectDurationsByRun[run.run_id];
      }
    }

    return {
      generated_at: new Date().toISOString(),
      runs,
      flaky,
      regressions,
      slowest,
      files,
      tests,
      project_trends: projectDurationsRows.map((r) => ({ project: r.project })),
    };
  }

  /**
   * Reconstructs full ReportData for a specific historical test run from SQLite.
   *
   * @param runId - The run identifier to look up.
   * @returns ReportData structure ready for dashboard hydration, or null if run is not found.
   */
  async getRunReport(runId: string): Promise<ReportData | null> {
    await this.init();

    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const runRow = this.db.prepare('SELECT * FROM history_runs WHERE run_id = ?').get(runId) as
      Record<string, unknown> | undefined;

    if (!runRow) {
      return null;
    }

    const testCaseRows = this.db
      .prepare('SELECT * FROM history_test_cases WHERE run_id = ? ORDER BY id ASC')
      .all(runId) as Record<string, unknown>[];

    const attachmentRows = this.db
      .prepare('SELECT * FROM history_attachments WHERE run_id = ? ORDER BY id ASC')
      .all(runId) as Record<string, unknown>[];

    // Group attachments by test_file + test_title (+ project if available)
    const attachmentsByTest = new Map<string, Attachment[]>();
    for (const att of attachmentRows) {
      const proj = att.project ? String(att.project) : '';
      const key = proj
        ? `${att.test_file}|${att.test_title}|${proj}`
        : `${att.test_file}|${att.test_title}`;
      if (!attachmentsByTest.has(key)) {
        attachmentsByTest.set(key, []);
      }
      attachmentsByTest.get(key)!.push({
        name: String(att.name || 'attachment'),
        contentType: att.content_type ? String(att.content_type) : 'application/octet-stream',
        path: att.file_path ? String(att.file_path) : null,
        body: att.body_text ? String(att.body_text) : null,
      });
    }

    const testCases: TestCaseModel[] = testCaseRows.map((tc) => {
      const suiteStr = String(tc.suite || '');
      const describePath = suiteStr ? suiteStr.split(' > ') : [];
      const tags: string[] = tc.tags ? JSON.parse(String(tc.tags)) : [];
      const proj = tc.project ? String(tc.project) : '';
      const testKeyWithProject = proj ? `${tc.file}|${tc.title}|${proj}` : `${tc.file}|${tc.title}`;
      const fallbackKey = `${tc.file}|${tc.title}`;
      const attachments =
        attachmentsByTest.get(testKeyWithProject) ||
        (attachmentsByTest.has(fallbackKey) ? attachmentsByTest.get(fallbackKey)! : []);

      const status = String(tc.status || 'passed') as TestCaseModel['status'];

      const errors: TestCaseModel['errors'] = tc.error_message
        ? [
            {
              name: 'Error',
              message: String(tc.error_message),
              stack: String(tc.error_stack || ''),
              location: tc.error_file
                ? {
                    file: String(tc.error_file),
                    line: Number(tc.error_line || 0),
                    column: 0,
                  }
                : null,
              snippet: '',
              cause: null,
            },
          ]
        : undefined;

      let steps: TestCaseModel['steps'] = [];
      if (tc.steps_json) {
        try {
          steps = JSON.parse(String(tc.steps_json));
        } catch {
          steps = [];
        }
      }

      let failedAttempts: TestCaseModel['failedAttempts'] = undefined;
      if (tc.failed_attempts_json) {
        try {
          failedAttempts = JSON.parse(String(tc.failed_attempts_json));
        } catch {
          failedAttempts = undefined;
        }
      }

      let stdout: string[] = [];
      if (tc.stdout_json) {
        try {
          stdout = JSON.parse(String(tc.stdout_json));
        } catch {
          stdout = [];
        }
      }

      let stderr: string[] = [];
      if (tc.stderr_json) {
        try {
          stderr = JSON.parse(String(tc.stderr_json));
        } catch {
          stderr = [];
        }
      }

      return {
        title: String(tc.title || ''),
        parent: describePath.length > 0 ? describePath[describePath.length - 1] : '',
        project: String(tc.project || 'default'),
        fileName: String(tc.file || ''),
        status,
        duration: Number(tc.duration_ms || 0),
        steps: steps && steps.length > 0 ? steps : undefined,
        errors,
        stdout: stdout && stdout.length > 0 ? stdout : undefined,
        stderr: stderr && stderr.length > 0 ? stderr : undefined,
        annotations: [],
        attachments: attachments.length > 0 ? attachments : undefined,
        tags,
        describePath,
        attempts: Number(tc.attempts || 1),
        failedAttempts,
      };
    });

    const suites = buildSuitesFromCases(testCases);

    const runnerVersion = runRow.runner_version ? String(runRow.runner_version) : undefined;
    const summary: ResultSummary = {
      total: Number(runRow.run_total || 0),
      passed: Number(runRow.run_passed || 0),
      flaky: Number(runRow.run_flaky || 0),
      failed: Number(runRow.run_failed || 0),
      skipped: Number(runRow.run_skipped || 0),
      timedOut: Number(runRow.run_timed_out || 0),
      interrupted: Number(runRow.run_interrupted || 0),
      startTime: String(runRow.started_at),
      endTime: String(runRow.ended_at),
      duration: Number(runRow.run_duration_ms || 0),
      totalSequentialDuration:
        runRow.run_sequential_duration_ms !== null
          ? Number(runRow.run_sequential_duration_ms)
          : undefined,
      numberOfProjects: Number(runRow.run_projects || 1),
      workers: runRow.run_workers !== null ? Number(runRow.run_workers) : undefined,
      gitBranch: runRow.git_branch ? String(runRow.git_branch) : undefined,
      gitCommit: runRow.git_commit ? String(runRow.git_commit) : undefined,
      gitCommitFull: runRow.git_commit_full ? String(runRow.git_commit_full) : undefined,
      playwrightVersion: runRow.runner === 'vitest' ? undefined : runnerVersion,
      vitestVersion: runRow.runner === 'vitest' ? runnerVersion : undefined,
      osName: runRow.os_name ? String(runRow.os_name) : undefined,
      executionEnvironment: runRow.execution_environment
        ? String(runRow.execution_environment)
        : undefined,
      testEnvironment: runRow.test_environment ? String(runRow.test_environment) : undefined,
    };

    const configWarnings = parseStringArray(runRow.config_warnings);
    const systemNotices = parseStringArray(runRow.system_notices);
    const runner = normalizeRunner(runRow.runner, summary);

    const testRun: TestRun = {
      summary,
      suites,
      projectName: String(runRow.project_name || 'Zen Reports'),
      testRunName: String(runRow.run_name || runId),
      rawTestRunName: runRow.raw_test_run_name ? String(runRow.raw_test_run_name) : undefined,
      executorName: runRow.executor_name ? String(runRow.executor_name) : undefined,
      executorEmail: runRow.executor_email ? String(runRow.executor_email) : undefined,
      runner,
      enableHistory: 'auto',
      configWarnings,
      systemNotices,
    };

    return { testRun };
  }

  /**
   * Migrates historic test runs from individual JSONL files into the SQLite database.
   * Scans each file line-by-line for the first valid run record, resiliently skipping
   * corrupted lines while importing all remaining valid test case executions. Skips
   * files whose run_id already exists in the database.
   *
   * @param runsDir - Directory containing JSONL files.
   * @param deleteSourceFiles - If true, removes source JSONL files after successful migration.
   * @returns Migration result counts and duration.
   */
  migrateFromRunsDir(runsDir: string, deleteSourceFiles = false): MigrationResult {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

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

    const existingRows = this.db.prepare('SELECT run_id FROM history_runs').all() as {
      run_id: string;
    }[];
    const existingRunIds = new Set(existingRows.map((r) => r.run_id));

    const insertRunStmt = this.db.prepare(`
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

    const insertTestStmt = this.db.prepare(`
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

    this.db.exec('BEGIN TRANSACTION;');

    try {
      for (const file of files) {
        const filePath = path.join(runsDir, file);
        const content = fs.readFileSync(filePath, 'utf8');
        const lines = content.trim().split('\n');
        if (lines.length === 0 || !lines[0]) continue;

        // Scan for the first parseable line that contains a valid run_id
        let firstRow: Record<string, unknown> | null = null;
        let firstRowIndex = -1;

        for (let i = 0; i < lines.length; i++) {
          if (!lines[i].trim()) continue;
          try {
            const parsed = JSON.parse(lines[i]);
            if (parsed && typeof parsed === 'object' && parsed.run_id) {
              firstRow = parsed;
              firstRowIndex = i;
              break;
            }
          } catch (parseErr) {
            warnCorruptedLine(file, i + 1, parseErr);
          }
        }

        if (!firstRow || !firstRow.run_id) {
          console.warn(
            `\x1b[33m⚠\x1b[0m [history migrate] Could not find any valid test record with a run_id in "${file}". Skipping entire file.`
          );
          continue;
        }

        const runId = String(firstRow.run_id);
        if (existingRunIds.has(runId)) {
          skippedRuns++;
          if (deleteSourceFiles) {
            filesToDelete.push(filePath);
          }
          continue;
        }

        const migratedProjectName = String(firstRow.project_name || 'Project');
        const migratedProjectId =
          optString(firstRow.project_id) || deriveProjectId(migratedProjectName);

        const migratedStartedAt = String(firstRow.started_at || new Date().toISOString());

        insertRunStmt.run(
          runId,
          String(firstRow.run_name || 'Test Run'),
          migratedProjectId,
          migratedProjectName,
          migratedStartedAt,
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
          if (lineIndex === firstRowIndex && firstRow) {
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

          insertTestStmt.run(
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
          migratedTestCases++;
        }

        if (deleteSourceFiles) {
          filesToDelete.push(filePath);
        }
      }

      if (latestMigratedProjectId) {
        this.db
          .prepare("INSERT OR IGNORE INTO history_meta (key, value) VALUES ('project_id', ?)")
          .run(latestMigratedProjectId);
      }

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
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

  /**
   * Closes the active database connection.
   */
  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}
