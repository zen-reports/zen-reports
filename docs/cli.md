# Zen Reports CLI Reference (`zr`)

Zen Reports provides a built-in command-line interface executable (`npx zr` or `npx zen-reporter`) for previewing test reports, diagnosing runtime environments, performing cross-run test intelligence analytics, and managing the local SQLite historical database.

---

## Execution Modes

### 1. Interactive Menu Mode (TTY)

When executed without arguments in an interactive terminal session (`process.stdin.isTTY` and `process.stdout.isTTY`), `npx zr` launches a guided wizard powered by `@clack/prompts`:

```bash
npx zr
```

- **Interactive Selection**: Navigate commands, subcommands, and options using your arrow keys and press `Enter` to select.
- **Source Switching (History Menu)**: The History menu opens on the source matching your configured history mode — **Remote** when `history.mode: 'remote'` is configured with resolvable credentials, otherwise **Local**. When both remote history configuration and a local `history.db` exist, a **Switch Source** option appears to toggle between them. The remote source serves the full history surface — Runs, Generate Report, and analytics (Flaky/Regressions/Slow/Spec Files/Tests/Trends) — via the server's `/api/v1/history` aggregates. Project scope resolves from `history.projectId`/`ZEN_PROJECT_ID` without prompting; when unset, the menu auto-selects a single visible project or prompts you to select a project when multiple projects exist.
- **Server Availability Check (History Menu)**: When remote history is configured, a **Check Server Availability** action pings the remote server's `/health` endpoint with a user-supplied timeout (default 5 seconds, capped at 300) and reports the HTTP status and round-trip latency, so slow-but-working servers stay distinguishable from unreachable ones. It verifies server reachability rather than API-key validity. The same check is available non-interactively via `npx zr history health [--timeout N]`.
- **History Upload (Fallback Catch-up)**: The History menu includes an **Upload** entry that interactively lists local runs in `history.db`, lets you select serial numbers, ranges, or `all`, and re-uploads the chosen fallback runs to the remote server. See `npx zr history upload` below and [configuration.md](configuration.md#failure--fallback--re-upload-behavior).
- **Escape Key Handling**: Press `Esc` at any sub-prompt or confirmation dialog to step back to the previous menu level or safely cancel the operation.
- **Integrated Pagination**: Commands producing tabular output (including **Summary → Run Summary**, **Project Breakdown**, and **File Breakdown**) support interactive paging (`Next <N>`, `Show All Remaining (<N>)`, `Export to CSV`, `Finish & Back`).

### 2. Direct Command Execution (Non-Interactive / CI Pipelines)

When run with specific command-line arguments or in non-TTY environments (such as CI/CD runners, GitHub Actions, or pipes):

- Prompts are automatically bypassed.
- Invoking `npx zr` without arguments prints help and exits `0` instead of starting a blocking server (use `npx zr show [--remote]` explicitly).
- Defaults to standard non-interactive limits (e.g. top 25 records).
- Exits cleanly with standard exit codes (`0` on success, `1` on error).

---

## Test Execution Terminal Summary

When tests are executed with Zen Reports configured as the Playwright or Vitest reporter, Zen Reports streams test status in real-time and prints an ASCII summary table on completion:

- **Live TTY Stream**: Differentiates between initial failure retry attempts (`🔁 [RETRYING] ... (attempt 1/2)`), tests recovered on retry (`🔄 [FLAKY] ... (passed on attempt 2/2)`), and fatal failures (`❌ [FAILED] ...`).
- **Terminal Summary Table**: A header block identifying the run is printed above the table, followed by the table providing complete visibility into all outcomes, ensuring column counts sum to the total:

  ```text
  Test Summary
  ============
  Project: My E2E Project
  Test Run Name: Test Run #1
  Executed by: Jane <jane@example.com>
  Execution Environment: CI
  Test Environment: staging

  +--------+----------+-----------+-------+--------+-------+--------+-----------+-------------+---------+
  | Status | Duration | Pass Rate | Total | Passed | Flaky | Failed | Timed Out | Interrupted | Skipped |
  +--------+----------+-----------+-------+--------+-------+--------+-----------+-------------+---------+
  | PASSED | 12s      | 100%      | 25    | 24     | 1     | 0      | 0         | 0           | 0       |
  +--------+----------+-----------+-------+--------+-------+--------+-----------+-------------+---------+
  ```

  _(Note: `Passed` represents first-run clean passes, while `Flaky` tracks tests that failed initially but passed on retry. The `Executed by` line appears only when the run's executor could be resolved — see [Executor Tracking](configuration.md#6-executor-tracking-automatic). The `Test Environment` line is always shown, falling back to `Not configured` when no value is set.)_

---

## Core Commands

### Report & Environment

| Command                     | Description                                                                                                                                                                                                                                                                                                                                         |
| :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx zr show`               | Launch the local HTTP report server (127.0.0.1) and open `index.html` in your default browser.                                                                                                                                                                                                                                                      |
| `npx zr show --remote`      | Proxy `/api/runs` and `/api/runs/:id` to the configured remote server (and refresh `history.json`) so you can browse and switch between remote runs locally. Credentials resolve from `--server-url`/`--api-key` flags, the `ZEN_SERVER_URL`/`ZEN_SERVER_API_KEY` env vars, or the Zen config file.                                                 |
| `npx zr summary`            | Generate a concise Markdown summary snippet of the latest test run with environment info (ideal for CI PR comments or job steps). Supports `--interactive` for a plain terminal overview with paginated failed tests (15 per page, CSV export, and `Finish & Back`), as used by the interactive `zr` menu (**Summary → Run Summary**).              |
| `npx zr summary --projects` | Print a per-project breakdown table (pass rate, status counts, durations) for the current run. Supports `--limit <N>` (non-negative integer, `0` allowed), `-e, --export [filename]`, and `--interactive` for paginated menu output (ignored when `--export` is specified).                                                                         |
| `npx zr summary --files`    | Print a per-spec-file breakdown table (pass rate, status counts, durations) for the current run. Supports `--limit <N>` (non-negative integer, `0` allowed), `-e, --export [filename]`, and `--interactive` for paginated menu output (ignored when `--export` is specified).                                                                       |
| `npx zr summary --remote`   | Summarize the most recent run from a remote server instead of the local `report.json` (useful for fresh checkouts or CI jobs that do not run tests). Resolves credentials from `--server-url`/`--api-key`/`--project-id` flags, `ZEN_SERVER_URL`/`ZEN_SERVER_API_KEY`/`ZEN_PROJECT_ID` env vars, or Zen config (prefer `ZEN_SERVER_API_KEY` in CI). |

> **Note (`zr show --remote`):** `zr show` resolves configuration from `<outputDir>/.zen-config.json` first, then falls back to the project Zen config file (`zen.config.ts`/`.js`). Because `.zen-config.json` does not store secrets, you must provide an API key via `history.apiKey` in the Zen config file or the `ZEN_SERVER_API_KEY` environment variable (e.g., `ZEN_SERVER_API_KEY=<key> npx zr show --remote`); otherwise `zr show --remote` prints a warning and falls back to local `history.db`. If the remote server rejects the configured `projectId` with `403`, `/history.json` forwards the `403` so the UI clears remote/local history and displays an error banner; `/zen-config.json` also redacts `history.apiKey`.
>
> **Query filters:** the proxied `/api/runs` endpoint accepts `projectId`, `executionEnvironment`, `testEnvironment`, and `windowSize` query parameters (e.g. `/api/runs?projectId=frontend-e2e&windowSize=25`). They are forwarded to the active history store — remote or local SQLite — so callers can scope the results to a single project or environment. The response is the **full filtered `HistoryData`** payload: `runs` plus every analytics section (flaky, slowest, regressions, spec files, tests, and trends) is scoped to the matching runs; `runs` remains a top-level field, so callers that only read `.runs` are unaffected.
>
> **Project discovery:** `/api/projects` returns `{ data: [...] }` with one entry per project that has runs (`projectId`, `projectName`, `runCount`, `lastRunAt`, `lastRunStatus`), newest activity first. It is served identically in local and remote mode, and matches the shape of the remote `GET /api/v1/projects` endpoint.
>
> **Dashboard project filter:** when `/api/projects` returns more than one project, both the header breadcrumb and the run switcher modal (`zr show` → **Switch Execution Run**) show a searchable project filter dropdown (inline next to the search box in the modal). Selecting a project reloads the dashboard scoped to that project; the dropdown stays hidden when only one project exists or in offline single-file reports, which have no API to enumerate projects. Projects are grouped by `history.projectId` when configured, otherwise by a deterministic `projectId` derived from the project name and persisted in `history.db` — set an explicit `projectId` for full control across fresh checkouts, see [History Configuration Details](configuration.md#history-configuration-details-history).
>
> **Deep links:** the selected project is reflected in the address bar as `?projectId=<id>` (for example `http://127.0.0.1:4173/?projectId=frontend-e2e`), so a filtered dashboard can be bookmarked or shared. It coexists with `?runId=`, which selects the report independently: switching back to the latest run drops `runId` but keeps `projectId`. Changing the project filter resets the report to that project's latest run, so `runId` is dropped in the same step. A `projectId` that no longer has runs is discarded on load rather than left as an invisible filter.

> **Note:** `--projects` and `--files` are mutually exclusive — passing both aborts with an error.

> **Example (`zr summary` output):** The Markdown summary opens with the run title, then a two-line metadata blockquote mirroring the dashboard's **Test Run Info** strip ordering (run scope and environment first, then execution details), followed by the status table:
>
> ```md
> ### 📊 Test Run Summary: My E2E Project — Test Run #1
>
> > **Projects:** `1` | **Files:** `12` | **Test Environment:** `staging` | **Executed by:** `Jane Doe`
> > **Workers:** `4` | **Playwright:** `v1.50.0` | **OS:** `Ubuntu Linux` | **Branch:** `main` (`abc1234`)
>
> | Status | Duration | Pass Rate | Total | Passed | Flaky | Failed | Timed Out | Interrupted | Skipped |
> | :----: | :------: | :-------: | :---: | :----: | :---: | :----: | :-------: | :---------: | :-----: |
> | PASSED |   12s    |   100%    |  25   |   24   |   1   |   0    |     0     |      0      |    0    |
> ```
>
> When no `testEnvironment` is configured, a 💡 hint line is appended below the metadata strip, matching the terminal footer wording.
>
> **Summary Output Modes (Direct vs. Interactive):** `zr summary` intentionally produces two different formats depending on whether `--interactive` is passed:
>
> | Mode                                                                                 | Output Format                                                                                         | Failed Tests Handling                                                                                                                                                                                            | Typical Use                                                               |
> | :----------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------ |
> | **Direct** (`npx zr summary`, including on a TTY)                                    | GitHub-flavored Markdown (heading, blockquote metadata, pipe table)                                   | Bullet list capped at **15** items, ending with `- ... and <N> more failed tests`                                                                                                                                | CI pipelines (`$GITHUB_STEP_SUMMARY`, PR comments), pipes, and copy-paste |
> | **Interactive** (`npx zr summary --interactive` or `zr` → **Summary → Run Summary**) | Plain styled terminal output (bold header, metadata lines, Unicode box status table; no raw Markdown) | Paginated ASCII table (**15** per page) with `Next <N>`, `Show All Remaining (<N>)`, `Export to CSV`, and `← Finish & Back` (falls back to non-interactive table without prompts when stdin/stdout is not a TTY) | Exploring failures and breakdowns in a terminal session                   |
>
> Passing `--interactive` with `--projects` or `--files` likewise switches those breakdown tables to paginated interactive mode (with `Export to CSV` and `← Finish & Back`). In interactive mode, `--limit <N>` sizes the first page rather than strictly capping total browsable rows (`--limit 0` exits cleanly with `Showing 0 of <N> ...`). `--interactive` is ignored (with a warning) when combined with `--export`, and non-TTY streams automatically fall back to non-interactive table output with a warning on stderr.

| `npx zr env` | Print diagnostic system information (Node.js, OS, the detected test runner version (`@playwright/test` or `vitest`), and the `zen-reporter` version). |
| `npx zr mcp [--local \| --remote]` | Start a stdio MCP server exposing `get_schema`, `query_reports`, and `debug_latest_failures` for AI agents (auto-detects remote Zen Server or local SQLite `history.db`). |
| `npx zr version`, `-v`, `--version` | Print the `@zen-reports/zen-cli` package version. |
| `npx zr help`, `-h`, `--help` | Print standard CLI help and subcommand descriptions. |

---

## History & Intelligence (`zr history`)

> **Note**: Local history commands query the embedded SQLite database (`history.db`) using Node's built-in `node:sqlite` — no additional packages are required. Local analytics commands (`runs`, `flaky`, `regressions`, `slow`, `trends`, `files`, `tests`) migrate any legacy `.jsonl` run logs into it automatically, while `report`, `projects`, `clean`, `vacuum`, and `upload` require an existing `history.db` (and do not auto-migrate). In the interactive `zr` menu, selecting `Generate Report` (in Local mode), `Upload`, `Clean History`, or `Vacuum Database` when only legacy `runs/*.jsonl` files exist prompts you to migrate first.

> **Note**: Remote commands (`zr show --remote`, `zr summary --remote`, `zr history runs --remote`, `zr history report --remote`, `zr history projects --remote`, and remote analytics commands) query the remote server directly — they do not require a local `history.db`. Credentials resolve from `--server-url`/`--api-key` flags, the `ZEN_SERVER_URL`/`ZEN_SERVER_API_KEY` env vars (prefer env vars in CI so secrets stay out of process listings), or the Zen config file; when `--remote` is requested on history commands but credentials are missing, a warning is printed and local history is used instead.

### Subcommands

| Command                                       | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx zr history`                              | List historical test runs with start time, executor, duration, tests count, and pass/fail metrics.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `npx zr history runs`                         | Alias for `npx zr history`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `npx zr history projects [--remote]`          | List projects with recorded runs (project ID, name, run count, last run timestamp, latest status) — from local `history.db` or the configured remote server. Supports `--all` and `--limit <N>` (sliced client-side). Use the IDs with `--project`.                                                                                                                                                                                                                                                                  |
| `npx zr history health [--timeout N]`         | Ping the remote server's `/health` endpoint to check availability. Reports the HTTP status and round-trip latency; exits `0` when the server responds with a 2xx/3xx status, `1` on timeout, a non-OK response, or a network error. `--timeout <seconds>` defaults to 5 (max 300). Credentials resolve from `--server-url`/`--api-key` flags, the `ZEN_SERVER_URL`/`ZEN_SERVER_API_KEY` env vars, or the Zen config.                                                                                                 |
| `npx zr history files [--remote]`             | Group and summarize historical execution metrics by spec file. Filter with `--project <ID>`, `--project-name <NAME>`, `--file <FILE>`, or `--run-id <ID>` (remote `--project-name`/`--run-id` require an updated Zen Server).                                                                                                                                                                                                                                                                                        |
| `npx zr history tests [--remote]`             | Aggregate granular execution counts, pass rates, and average durations per test case. Filter with `--project <ID>`, `--project-name <NAME>`, `--file <FILE>`, or `--run-id <ID>` (remote `tests` and `--project-name`/`--run-id` require an updated Zen Server).                                                                                                                                                                                                                                                     |
| `npx zr history flaky [--remote]`             | Identify flaky tests that failed in some runs and passed in others or recovered on retry.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `npx zr history regressions [--remote]`       | List tests that passed in a previous run but failed or timed out in the latest run.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `npx zr history slow [--limit N] [--remote]`  | Rank slowest test cases across runs by average duration (default limit: 10; local queries exclude skipped rows from `avg_duration_ms`, `max_duration_ms`, `last_duration_ms`, and `runs`, omit skipped-only tests, and keep `last_run_at`/`last_run_status` reflecting the latest run).                                                                                                                                                                                                                              |
| `npx zr history trends [passrate] [--remote]` | Display historical pass rate percentages per run over time with delta changes.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npx zr history trends duration [--remote]`   | Display execution duration progression per run over time with delta changes.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `npx zr history report`                       | Build or update `history.json` for report dashboard inspection without running tests. Accepts `--project <ID>`, `--window-size <N>`, `--execution-env <NAME>`, and `--test-env <NAME>` in both local and `--remote` modes. With `--remote`, builds `history.json` from the configured remote server (no local `history.db` required); against servers without `/api/v1/history`, the fallback writes runs only (empty analytics sections).                                                                           |
| `npx zr history upload`                       | Interactively select and upload local SQLite fallback runs to the remote server. Server URL, API key, and project ID come from the Zen config file/`.zen-config.json` or the `--server-url`, `--api-key`, and `--project-id` flags (falling back to the `ZEN_SERVER_URL`, `ZEN_SERVER_API_KEY`, and `ZEN_PROJECT_ID` env vars); if the server URL or API key is unset, you are prompted interactively. A missing project ID is **not** prompted — each selected run then fails individually with an ingestion error. |
| `npx zr history --remote`                     | Query historical runs from the configured remote server instead of local `history.db` (no local DB required). Accepts `--project <ID>`, `--window-size <N>`, `--execution-env <NAME>`, and `--test-env <NAME>` to scope the query, plus `--server-url`/`--api-key` credential flags.                                                                                                                                                                                                                                 |

> **Project & environment scoping**: `--project <ID>`, `--execution-env <NAME>`, `--test-env <NAME>`, and `--window-size <N>` scope queries across both local and remote history commands (`runs`, `report`, `flaky`, `regressions`, `slow`, `trends`, `files`, `tests`) — discover project IDs with `npx zr history projects [--remote]`. When `--project` is omitted, `--remote` queries fall back to the configured `history.projectId` / `ZEN_PROJECT_ID`, whereas local `history.db` queries remain unscoped. When `--window-size` is omitted, local analytics commands (`runs`, `flaky`, `regressions`, `slow`, `trends`, `files`, `tests`) scan the full history, whereas `report` uses the store's default 50-run window. Use `--project-name <NAME>` and `--run-id <ID>` on `files`/`tests` to filter by runner project name or run ID (remote requires an updated Zen Server).

> **Remote analytics & runs**: the `runs`, `flaky`, `regressions`, `slow`, `trends`, `files`, and `tests` subcommands accept `--remote` to query the remote server's `/api/v1/history` aggregates — no local `history.db` required. They accept the same `--project <ID>`, `--execution-env <NAME>`, `--test-env <NAME>`, and `--window-size <N>` scoping flags and forward `?sections=` so the server only computes the requested section (older servers ignore `?sections=` and return the full payload). Under the external `zen-server` contract (not defined in this repository), `files` must return per-run, per-file, per-project breakdown rows (`run_id`, `started_at`, `file`, `project`, outcome counts, optional nullable `avg_duration_ms`); legacy compact `{ run_count, test_count, fail_count }` rows are no longer supported and are rejected as malformed responses (`invalid-response`). Likewise, `flaky` rows must include string `suite`, `file`, `title`, `project` fields, non-negative integer `failed_runs`, `passed_runs`, `recovered_by_retry`, `total_runs` counts, and optional nullable timestamp strings `last_flaky_at`/`last_seen_at` (legacy `flaky_runs` payloads without `recovered_by_retry` are rejected as `invalid-response`). Server-enforced row caps apply per section: `files` is capped at `5000` rows and `tests` at `20000` rows (retaining the most recent rows and returned oldest-first; when truncated, the server sets `X-Zen-Truncated` and the CLI prints a warning), while `flaky` is capped at the top `100` rows ordered by `failed_runs DESC, recovered_by_retry DESC, total_runs DESC` (no `X-Zen-Truncated` header). `--limit` on remote `slow` and `projects` slices client-side, so results may be bounded by the server's cap. If the configured server does not expose `/api/v1/history` (analytics), or the request fails at the transport level (timeout, unreachable host, or malformed response — surfaced as `RemoteNetworkError`), the command warns and falls back to local history; HTTP project-scope rejections (`400`/`403`) are surfaced as errors instead of falling back. Local-only maintenance commands (`clean`, `vacuum`, `migrate`) reject `--remote`. The interactive History menu's remote source serves these analytics as well, defaulting to Remote whenever remote history mode is configured with resolvable credentials.

### Global Table & Display Options

All table-producing history commands (`runs`, `files`, `tests`, `flaky`, `regressions`, `slow`, `trends`) support standard display flags:

- **`--all`**: Display or export all records, bypassing the default 25-record pagination window (mutually exclusive with `--limit`).
- **`--limit <N>`**: Limit output or export to the top `N` records (e.g. `--limit 10`; positive integer required on history commands; mutually exclusive with `--all`).
- **`-e, --export [filename]`**: Export query results directly to an RFC 4180 compliant CSV file. Prefer placing this flag at the end of the command (e.g. `trends duration --export` or `slow 5 --export`) so a positional argument is not parsed as the filename.
- **`--interactive`**: Enable interactive pagination mode when running on a TTY (safely falls back to non-interactive table output with a stderr warning when stdin/stdout is piped or redirected).

---

## CSV Dataset Export (`--export` / `-e`)

Any history analytics table can be exported to CSV format for external analysis in spreadsheets, BI tools, or archival:

```bash
# Export flaky tests using default timestamped filename in <historyDir>/
npx zr history flaky --export

# Export top 10 slowest tests with a custom output filename
npx zr history slow --limit 10 -e slowest-tests.csv

# Export entire historical runs dataset
npx zr history runs --all --export all-runs.csv
```

### Auto-Generated Filenames

When no target path is supplied with `--export`, the CSV file is automatically written to `<historyDir>/<dataset-slug>_<YYYY-MM-DD_HHmm>.csv` (e.g. `zen-report/flaky-tests_2026-11-08_2235.csv`).

---

## Database Maintenance & Cleanup

### Cleaning History (`zr history clean`)

Reclaim disk space by safely removing old historical runs from SQLite and deleting orphaned disk attachments:

```bash
# Preview what would be removed without deleting anything
npx zr history clean --keep 50 --dry-run

# Retain the latest 50 runs and purge older runs
npx zr history clean --keep 50

# Delete the 10 most recent runs
npx zr history clean --recent 10

# Delete a specific run by its run ID
npx zr history clean --run-id "2026-11-08T18:00:00.000Z__run-101"

# Delete run by unique run name
npx zr history clean --run-name "PR-Check-101"

# Delete all historical runs
npx zr history clean --all -y
```

#### Available Options for `clean`

| Option              | Description                                                                                                                   |
| :------------------ | :---------------------------------------------------------------------------------------------------------------------------- |
| `--all`             | Delete all historical runs and attached media.                                                                                |
| `--recent <N>`      | Delete the most recent `N` runs (positive integer required).                                                                  |
| `--keep <N>`        | Retain the latest `N` runs, purging older ones (positive integer required; `--keep 0` is rejected — use `--all` to wipe all). |
| `--run-id <ID>`     | Delete a single run matching the unique run ID.                                                                               |
| `--run-name <NAME>` | Delete a run matching the unique run name (prompts if ambiguous).                                                             |
| `--dry-run`         | Preview runs and attachments to be deleted without modifying disk.                                                            |
| `--vacuum`          | Force SQLite `VACUUM` repacking (enabled automatically when >= 10 runs are removed; mutually exclusive with `--no-vacuum`).   |
| `--no-vacuum`       | Skip `VACUUM` repacking to speed up deletion (mutually exclusive with `--vacuum`).                                            |
| `-y, --yes`         | Skip confirmation prompt for CI automation.                                                                                   |

> **Note**: Target selectors (`--all`, `--recent`, `--keep`, `--run-id`, `--run-name`) are mutually exclusive — specify at most one. `--vacuum` and `--no-vacuum` are also mutually exclusive. Shared attachment files still referenced by surviving runs are preserved.

### Repacking SQLite Database (`zr history vacuum`)

Directly repack `history.db` using SQLite's `VACUUM` command to reclaim unused space from deleted records back to the operating system:

```bash
npx zr history vacuum
```

### Migrating Legacy Logs (`zr history migrate`)

Seamlessly migrate historical `.jsonl` runs into the unified `history.db` SQLite store:

```bash
# Migrate legacy JSONL runs into history.db
npx zr history migrate

# Migrate and clean up old JSONL files after successful migration
npx zr history migrate --clean
```

> 📖 **Full Guide**: For detailed schema mappings, automatic migration options, and troubleshooting, see the [JSONL to SQLite Migration Guide](history-migration.md).

---

## Environment Variables

| Variable             | Description                                                                                                                                                                                                                                                                                                                                      |
| :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ZEN_REPORT_OUTPUT`  | Override default output folder path (defaults to `zen-report`).                                                                                                                                                                                                                                                                                  |
| `PW_REPORTER_OUTPUT` | Legacy alias of `ZEN_REPORT_OUTPUT`; still honored for backwards compatibility.                                                                                                                                                                                                                                                                  |
| `ZEN_EXECUTOR_NAME`  | Explicit executor name recorded on the run (auto-resolved from CI env vars, git config, and OS user when unset — see [Executor Tracking](configuration.md#6-executor-tracking-automatic)).                                                                                                                                                       |
| `ZEN_EXECUTOR_EMAIL` | Explicit executor email recorded on the run (auto-resolved from CI env vars and git config when unset).                                                                                                                                                                                                                                          |
| `ZEN_REPORT_ENV`     | Target environment label recorded on the run as `testEnvironment` (e.g. `staging`, `prod`); takes precedence over the root `testEnvironment` config option, allowing per-run overrides in CI. When neither is set, the run records `testEnvironment: 'Not configured'`. Shown in the dashboard's Test Run Info strip regardless of history mode. |
| `ZEN_SERVER_URL`     | URL of the Zen Server instance for remote history mode; read by run ingestion (fallback for `history.serverUrl`) and by the `--remote` CLI browsing commands.                                                                                                                                                                                    |
| `ZEN_SERVER_API_KEY` | API key for authenticating with the Zen Server instance (remote history mode); required for remote mode. Read by run ingestion (fallback for `history.apiKey`) and by the `--remote` CLI browsing commands.                                                                                                                                      |
| `ZEN_PROJECT_ID`     | Stable project identifier grouping history runs; read by local and remote ingestion (fallback for `history.projectId`), and used as the default `--project` scope for `--remote` history queries when `--project` is omitted.                                                                                                                    |
| `ZEN_CONFIG_FILE`    | Loads exactly this config file (resolved against the working directory), bypassing auto-discovery; a missing file is a hard error.                                                                                                                                                                                                               |
| `CI`                 | Standard CI detection variable; when set, the run records `executionEnvironment: 'ci'` (otherwise `'local'`), shown in the dashboard header as an execution environment chip.                                                                                                                                                                    |
