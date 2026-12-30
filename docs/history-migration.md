# JSONL to SQLite History Migration Guide

This guide details how Zen Reports migrates historical test run data from legacy newline-delimited JSON (`.jsonl`) files into SQLite (`history.db`), and how migrated runs reach a remote Zen Server (PostgreSQL). It covers the architectural rationale, automatic migration on reporter startup in local history mode, manual migration using the `zr history migrate` CLI command, interactive migration via the `zr` menu, uploading history to a remote server, error handling, and verification.

---

## Background & Architecture

Zen Reports' predecessor, [`@arpanp/zen-reporter`](https://www.npmjs.com/package/@arpanp/zen-reporter), stored historical test runs as individual `.jsonl` files under `<outputDir>/runs/*.jsonl`. While simple, per-run files posed several challenges at scale:

- High filesystem I/O and directory traversal latency when scanning dozens or hundreds of runs.
- Lack of indexed queries for analytical metrics (flakiness detection, regression tracking, duration percentiles).
- Inefficient artifact archival in CI/CD pipelines.

Zen Reports transitioned to an embedded SQLite database (`history.db`) utilizing Node's built-in `node:sqlite` module (Node.js >= 24.0.0) with WAL (Write-Ahead Logging) mode. To ensure a seamless upgrade path, Zen Reports provides both **automatic** and **manual** migration mechanisms.

```mermaid
flowchart TD
    subgraph LegacyStorage["Legacy Storage"]
        J1["runs/2026-11-01T10-00-00.jsonl"]
        J2["runs/2026-11-02T12-30-00.jsonl"]
        J3["runs/2026-11-03T15-45-00.jsonl"]
    end

    subgraph MigrationPaths["Migration Paths"]
        Auto["Automatic Migration<br/>(local mode, on history-store init)"]
        Manual["Manual Migration CLI<br/>(npx zr history migrate)"]
        Menu["Interactive Menu<br/>(npx zr -> Migrate JSONL)"]
    end

    subgraph SqliteStore["SQLite Storage (history.db)"]
        Runs["history_runs table<br/>(run summaries, git, workers)"]
        Tests["history_test_cases table<br/>(spec executions, errors, tags)"]
        View["history_view<br/>(unified analytical view)"]
    end

    LegacyStorage --> Auto
    LegacyStorage --> Manual
    LegacyStorage --> Menu

    Auto -->|Transaction Batch| SqliteStore
    Manual -->|Transaction Batch| SqliteStore
    Menu -->|Transaction Batch| SqliteStore
```

> **Note**: Automatic migration applies to **local** history mode only. Remote-mode runs — including their local fallback writes and pending-payload rehydration — open the store with `autoMigrate: false` and never import legacy files automatically; see section 1.

---

## 1. Automatic Migration

Zen Reports performs automatic migrations silently in the background when initializing local SQLite storage for **local** history mode (`history.mode` unset or `'local'`). Remote-mode runs never auto-migrate legacy files — see "Remote-Mode Fallback Never Auto-Migrates" below.

### How It Works

1. When a reporter (Playwright or Vitest) completes a test run in local history mode, its history writer initializes `SqliteHistoryStore`.
2. It checks if a legacy `runs/` directory exists immediately adjacent to `history.db` (e.g., `<outputDir>/runs`).
3. If `.jsonl` files are found:
   - Existing run IDs in `history_runs` are retrieved to avoid duplicate insertions. A per-directory skip cache persisted in `history_meta` (`jsonl_skip_cache:<resolvedRunsDir>`) records `{ size, mtimeMs, runId }` for already-imported files so unchanged files skip header reads on subsequent runs; entries are invalidated when file `size`/`mtimeMs` changes, when the cached `run_id` is no longer present in `history_runs`, when files are removed from disk, or when `--clean` deletes source files.
   - Any un-migrated `.jsonl` files are parsed and inserted into `history_runs` and `history_test_cases` inside a single atomic SQLite transaction (opened lazily so warm cache-hit startups perform no write transaction).
   - Upon completion, Zen Reports displays an informational console notice:

     ```text
     ℹ Zen Reports: Successfully migrated 5 historical run(s) (120 test executions) to SQLite (zen-report/history.db).
     💡 You may safely remove the legacy "zen-report/runs" directory or run "npx zr history migrate --clean".
     ```

4. Source `.jsonl` files are **preserved** by default during automatic migration to avoid unexpected data loss.

### Disabling Automatic Migration

Automatic migration is built into the local store's initialization and is enabled by default for reporter runs in **local** history mode — there is no reporter configuration option to switch it off. The `autoMigrate` flag is an internal `SqliteHistoryStore` option. The local history analytics commands (`zr history`, `runs`, `flaky`, `regressions`, `slow`, `trends`, `files`, and `tests`) open the store with `autoMigrate: true`, so any adjacent legacy `.jsonl` logs are migrated on demand when you query them. The remaining commands that read or maintain an existing database (`zr show`, `zr history report`, `zr history projects`, `zr history clean`, `zr history vacuum`, and `zr history upload`) construct the store with `autoMigrate: false`, so they never trigger migration.

To manage migrations explicitly, rely on the manual path below: run `npx zr history migrate` (optionally with `--clean`) and delete the legacy `runs/` directory yourself once you are satisfied.

### Remote-Mode Fallback Never Auto-Migrates

When `history.mode` is `'remote'`, runs are ingested into the Zen Server, and the local SQLite store is only touched when ingestion fails and `fallbackToLocal` is enabled. That fallback write persists **only the current run** — it opens the store with `autoMigrate: false`, so adjacent legacy `runs/*.jsonl` files are never silently imported alongside a fallback run. Importing legacy data always stays an explicit operation (`zr history migrate`, or the menu's **Migrate JSONL** entry), which keeps remote-mode projects free of surprise local history and prevents legacy runs from appearing unintentionally in `zr history upload` selections.

---

## 2. Manual Migration via CLI (`zr history migrate`)

The `zr history migrate` command provides explicit control over the migration process and allows optional cleanup of legacy files.

### Syntax

```bash
npx zr history migrate [options]
```

### Options

| Flag               | Description                                                                                         |
| :----------------- | :-------------------------------------------------------------------------------------------------- |
| `--clean`          | Deletes the source `.jsonl` files from disk after they are successfully migrated into `history.db`. |
| `-d, --dir <path>` | Custom output directory containing `history.db` and the `runs/` subfolder (default: `zen-report`).  |

### Examples

#### Standard Migration (Preserve Source Files)

Run migration without deleting legacy files:

```bash
npx zr history migrate
```

**Output:**

```text
Migrating historical JSONL runs to SQLite (zen-report/history.db)...
✓ Migrated 12 runs (450 test executions) in 48ms. Skipped 3 already migrated runs.
```

#### Migration with Cleanup (`--clean`)

Migrate legacy records and automatically delete the source `.jsonl` files once saved:

```bash
npx zr history migrate --clean
```

**Output:**

```text
Migrating historical JSONL runs to SQLite (zen-report/history.db)...
✓ Migrated 12 runs (450 test executions) in 48ms. Skipped 3 already migrated runs.
✓ Cleaned up source JSONL files.
```

#### Custom Report Directory

If your reports are stored in a non-default directory (such as `test-results/report`):

```bash
npx zr history migrate --dir test-results/report --clean
```

---

## 3. Interactive Migration via Menu

If you prefer terminal-driven menus, you can execute the migration interactively:

1. Launch the interactive CLI menu:

   ```bash
   npx zr
   ```

2. Use arrow keys to select **History**:

   ```text
   ◆ What would you like to do?:
     Show Report
   │ History
     Summary
     Environment
     Help
     Exit
   ```

3. Choose **Migrate JSONL** in the history options menu:

   ```text
   ◆ History Options (Source: Local):
     Runs
     Flaky Tests
     Regressions
     Slow Tests
     Spec Files
     Tests
     Trends
     Generate Report
     Upload
     Clean History
     Vacuum Database
   │ Migrate JSONL (Migrate legacy .jsonl runs into SQLite)
     ← Back
   ```

   _(A **Switch Source** entry is shown at the top when both a remote history configuration and local history — `history.db` or legacy `runs/*.jsonl` — exist.)_
   _(A **Check Server Availability** entry is shown when a remote history configuration exists.)_
   _(When only legacy `runs/*.jsonl` files exist without `history.db`, selecting **Generate Report** (in Local mode), **Upload**, **Clean History**, or **Vacuum Database** prompts to run migration first while keeping the underlying CLI subcommands `autoMigrate: false`.)_

4. Confirm whether you want to delete source `.jsonl` files when prompted:

   ```text
   ◆ Delete source JSONL files after successful migration? (Esc to go back)
   │ ● No (Keep files)
     ○ Yes (Delete files)
   ```

---

## 4. Uploading Migrated Runs to a Remote Server (PostgreSQL)

Legacy JSONL data cannot be pushed to a remote Zen Server directly: `zr history migrate` is a local-only maintenance command and rejects `--remote`. Reaching PostgreSQL-backed remote history is an explicit two-stage pipeline — **JSONL → local SQLite → remote server**.

```mermaid
flowchart LR
    J["runs/*.jsonl"] -->|"Stage 1: zr history migrate"| S["history.db (SQLite)"]
    S -->|"Stage 2: zr history upload"| R["Zen Server POST /api/v1/runs"]
    R --> P[("PostgreSQL")]
```

### Stage 1 — Migrate JSONL into local SQLite

Run `npx zr history migrate` (optionally with `--clean`) as described in section 2. The upload stage reads runs from `history.db`, so legacy records must land there first.

### Stage 2 — Upload selected runs to the remote server

```bash
npx zr history upload
```

The command is interactive and requires a TTY. It checks for an existing `history.db` before prompting:

1. **Require a local database**: if no `history.db` exists, the command reports that no local SQLite history database was found and exits — run stage 1 first.
2. **Resolve remote configuration** from `--server-url` / `--api-key` / `--project-id` flags, then environment variables (`ZEN_SERVER_URL`, `ZEN_SERVER_API_KEY`, `ZEN_PROJECT_ID`), then `zen.config.ts` (or the cached `.zen-config.json` in the report directory). Missing server URL and API key are prompted for; a missing project ID is **not** prompted — runs then fail individually with ingestion errors instead of an upfront exit.
3. **List local runs** from `history.db` (opened with `autoMigrate: false`, so legacy JSONL is never imported here) and prompt for the Sr. No.(s) to upload (Esc cancels).
4. **Confirm cleanup**: optionally delete the uploaded runs from local SQLite after a successful upload.

Uploads are processed in chronological order (by `started_at`) so server-side `{N}` run numbering increments naturally. Each run is reconstructed from SQLite and re-ingested through the same ingestion path as a live remote run (`POST /api/v1/runs` with a minimum 30-second timeout); an explicit `projectId` is required, exactly as with reporter ingestion.

### Attachments During Upload

- Runs written by the reporter — including remote-fallback runs saved to local SQLite — carry attachment records: inline text attachments upload as body text, and file-based attachments (screenshots, videos, traces) are re-uploaded from disk via presigned PUT requests, up to 5 concurrent uploads. Missing attachment files are skipped with a warning notice instead of failing the run.
- **Legacy JSONL-migrated runs carry no attachments**: migration inserts only `history_runs` and `history_test_cases` rows, so uploaded migrated runs arrive with zero attachments regardless of what exists under `<outputDir>/attachments/`.

### Menu Shortcut

Selecting **Upload** in the interactive menu (`npx zr` → History → Upload) chains both stages: when only legacy `runs/*.jsonl` files exist without `history.db`, the menu prompts to migrate first (optionally deleting sources), then proceeds to the upload selection prompt.

### Verify on the Remote Server

```bash
npx zr history runs --remote
```

Lists runs from the configured remote server. When credentials are missing or the server is unreachable, the command prints a warning and falls back to local `history.db` — so compare the listed run names/IDs against what you uploaded (or query the server directly) to confirm the data actually landed in PostgreSQL.

---

## Schema Mapping Reference

During migration, each JSONL record line is parsed and mapped directly to SQLite relational tables:

### 1. Run Summary (`history_runs`)

Each `.jsonl` line is a flattened execution row carrying both run-level metadata and test-case fields; the first valid row supplies the run header and is also imported as a test case (see section 2). Columns added after the JSONL era — `raw_test_run_name`, `executor_name` / `executor_email`, `execution_environment`, `test_environment`, `config_warnings`, `system_notices`, `attachment_notices`, and `created_at` — are populated from the report model / config resolution at write time, not from JSONL; the executor columns are resolved automatically, see [Executor Tracking](configuration.md#6-executor-tracking-automatic).

| JSONL Field                  | SQLite Column (`history_runs`) | Type               | Default / Fallback                      |
| :--------------------------- | :----------------------------- | :----------------- | :-------------------------------------- |
| `run_id`                     | `run_id`                       | `TEXT PRIMARY KEY` | Required                                |
| `run_name`                   | `run_name`                     | `TEXT`             | `'Test Run'`                            |
| `project_id`                 | `project_id`                   | `TEXT`             | Derived from `project_name` when absent |
| `project_name`               | `project_name`                 | `TEXT`             | `'Project'`                             |
| `started_at`                 | `started_at`                   | `TEXT`             | Current ISO Timestamp                   |
| `ended_at`                   | `ended_at`                     | `TEXT`             | Current ISO Timestamp                   |
| `run_duration_ms`            | `run_duration_ms`              | `INTEGER`          | `0`                                     |
| `run_sequential_duration_ms` | `run_sequential_duration_ms`   | `INTEGER`          | `NULL`                                  |
| `run_total`                  | `run_total`                    | `INTEGER`          | `0`                                     |
| `run_passed`                 | `run_passed`                   | `INTEGER`          | `0`                                     |
| `run_flaky`                  | `run_flaky`                    | `INTEGER`          | `0`                                     |
| `run_failed`                 | `run_failed`                   | `INTEGER`          | `0`                                     |
| `run_skipped`                | `run_skipped`                  | `INTEGER`          | `0`                                     |
| `run_timed_out`              | `run_timed_out`                | `INTEGER`          | `0`                                     |
| `run_interrupted`            | `run_interrupted`              | `INTEGER`          | `0`                                     |
| `run_workers`                | `run_workers`                  | `INTEGER`          | `NULL`                                  |
| `run_projects`               | `run_projects`                 | `INTEGER`          | `1`                                     |
| `step_assertions`            | `step_assertions`              | `INTEGER`          | `0`                                     |
| `step_actions`               | `step_actions`                 | `INTEGER`          | `0`                                     |
| `step_network`               | `step_network`                 | `INTEGER`          | `0`                                     |
| `step_hooks`                 | `step_hooks`                   | `INTEGER`          | `0`                                     |
| `step_waits`                 | `step_waits`                   | `INTEGER`          | `0`                                     |
| `step_others`                | `step_others`                  | `INTEGER`          | `0`                                     |
| `git_branch`                 | `git_branch`                   | `TEXT`             | `NULL`                                  |
| `git_commit`                 | `git_commit`                   | `TEXT`             | `NULL`                                  |
| `git_commit_full`            | `git_commit_full`              | `TEXT`             | `NULL`                                  |
| `runner_version`             | `runner_version`               | `TEXT`             | `NULL`                                  |
| `runner`                     | `runner`                       | `TEXT`             | `NULL`                                  |
| `os_name`                    | `os_name`                      | `TEXT`             | `NULL`                                  |

### 2. Test Case Executions (`history_test_cases`)

Every valid row — including the first (run-header) row — is imported as a test case; rows lacking both `title` and `file` are skipped:

| JSONL Field       | SQLite Column (`history_test_cases`) | Type      | Default / Fallback               |
| :---------------- | :----------------------------------- | :-------- | :------------------------------- |
| `run_id`          | `run_id`                             | `TEXT`    | Parent `run_id` (foreign key)    |
| `file`            | `file`                               | `TEXT`    | `''`                             |
| `suite`           | `suite`                              | `TEXT`    | `''`                             |
| `title`           | `title`                              | `TEXT`    | `''`                             |
| `project`         | `project`                            | `TEXT`    | Trimmed string or `NULL`         |
| `status`          | `status`                             | `TEXT`    | `'passed'`                       |
| `duration_ms`     | `duration_ms`                        | `INTEGER` | `0`                              |
| `attempts`        | `attempts`                           | `INTEGER` | `1`                              |
| `failed_attempts` | `failed_attempts`                    | `INTEGER` | `0`                              |
| `passed_on_retry` | `passed_on_retry`                    | `INTEGER` | `1` if passed on retry, else `0` |
| `error_message`   | `error_message`                      | `TEXT`    | `NULL`                           |
| `error_stack`     | `error_stack`                        | `TEXT`    | `NULL`                           |
| `error_file`      | `error_file`                         | `TEXT`    | `NULL`                           |
| `error_line`      | `error_line`                         | `INTEGER` | `NULL`                           |
| `tags`            | `tags`                               | `TEXT`    | Serialized JSON string or `NULL` |

---

## Verifying the Migration

After migration completes, you can verify your historical data using the `zr history` subcommands:

1. **List Migrated Runs**:

   ```bash
   npx zr history
   ```

   Displays a formatted table of all historical runs now registered in `history.db` (`npx zr history runs` is the explicit alias).

2. **Inspect Migrated Data**:

   ```bash
   npx zr history runs --all
   ```

   Lists every migrated run with its test counts, pass rate, and status — confirming the JSONL records landed in `history.db`.

3. **Reclaim Database Storage (Optional)**:
   If you performed a large batch migration and cleaned up records, run `vacuum` to optimize the SQLite database file:

   ```bash
   npx zr history vacuum
   ```

---

## Troubleshooting & FAQ

### Are duplicate runs re-imported if I run migration twice?

No. Zen Reports checks existing run IDs before importing. If a run ID from a `.jsonl` file already exists in `history_runs`, it is skipped. When using `--clean`, already-migrated `.jsonl` files are safely deleted.

### What happens if a JSONL file is malformed?

In Zen Reports' legacy JSONL format, every record is a flattened test execution row containing both run-level metadata (`run_id`, `run_name`, `started_at`, etc.) and test case fields. The migration parser handles malformed rows with line-by-line recovery:

- **Corrupted line 1**: The parser logs a warning for line 1 and continues scanning subsequent lines in the file for the first valid record containing a `run_id`. Once found, it creates the `history_runs` record and imports all valid test cases from the remaining lines.
- **Corrupted test execution line**: Emits a warning identifying the filename, line number, `run_id`, and parser error (e.g. `⚠ [history migrate] Corrupted JSON line in "run-1.jsonl" (line 42, run_id: "2026-11-01T10-00-00"): ... Skipping line.`), skipping that specific line while continuing to migrate remaining valid test cases in the run.
- **Entire file corrupted**: If no line in the file can be parsed or contains a valid `run_id`, a warning is logged (`⚠ [history migrate] Could not find any valid test record with a run_id in "<file>". Skipping entire file.`) and the file is preserved on disk without interrupting the batch transaction.
- **Database error**: If an unexpected database-level error occurs, the entire batch transaction is rolled back safely via `ROLLBACK TRANSACTION`.

### Does this migrate test attachments or video recordings?

Binary attachments (screenshots, videos, trace files) reside in `<outputDir>/attachments/` and are not stored directly inside JSONL files. Their relative file paths are recorded in SQLite, and disk files remain accessible directly by the report dashboard and viewer.

### What if my database is missing newer columns like `project_id`?

Databases created before project scoping existed have no `project_id`, `execution_environment`, or `test_environment` column at all, which used to break `saveRun` and the dashboard's project filter. Zen Reports adds any missing column automatically the first time the store opens, and backfills `project_id` from each run's `project_name`. Historical runs therefore stay reachable by project rather than collapsing into an empty bucket — no manual migration or rebuild is required.
