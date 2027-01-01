# Zen Reports Configuration Guide

This guide covers all configuration options, type specifications, theme selections, and production recipes for `@zen-reports/zen-reporter-playwright` and `@zen-reports/zen-reporter-vitest`.

---

## Basic vs. Advanced Setup

In Playwright, reporters are configured in `playwright.config.ts` (or `playwright.config.js`). In Vitest, reporters are configured in `vitest.config.ts` (or `vitest.config.js`).

### Zero-Config Setup

By default, Zen Reports operates out of the box with sensible defaults (`outputDir: 'zen-report'`, `theme: 'Bamboo'`, automatic console tickers, local SQLite history, and OS-driven dark mode):

**Playwright (`playwright.config.ts`):**

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: '@zen-reports/zen-reporter-playwright',
});
```

**Vitest (`vitest.config.ts`):**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    reporters: ['@zen-reports/zen-reporter-vitest'],
  },
});
```

### Advanced Setup (Tuple Syntax)

To customize reporter behavior, pass an options object using the runner's reporter tuple syntax. The options object is a plain object — no type imports are required:

**Playwright (`playwright.config.ts`):**

```ts
import { defineConfig } from '@playwright/test';

const zenOptions = {
  outputDir: 'zen-report',
  projectName: 'E2E Test Automation',
  testRunName: 'Release Candidate #{N}',
  theme: 'Oasis',
  darkMode: false,
  singleSummaryFile: true,
  consoleProgress: 'auto',
  openAutomatically: 'on-failure-only',
};

export default defineConfig({
  reporter: [['@zen-reports/zen-reporter-playwright', zenOptions]],
});
```

**Vitest (`vitest.config.ts`):**

```ts
import { defineConfig } from 'vitest/config';

const zenOptions = {
  outputDir: 'zen-report',
  projectName: 'Unit & Integration Tests',
  testRunName: 'Release Candidate #{N}',
  theme: 'Oasis',
  darkMode: false,
  singleSummaryFile: true,
  consoleProgress: 'auto',
  openAutomatically: 'on-failure-only',
};

export default defineConfig({
  test: {
    reporters: [['@zen-reports/zen-reporter-vitest', zenOptions]],
  },
});
```

If you want to type the advanced `history` object, the package exports `HistoryConfig`, `LocalHistoryConfig`, `RemoteHistoryConfig`, and `DisabledHistoryConfig`:

```ts
import type { RemoteHistoryConfig } from '@zen-reports/zen-reporter-playwright';

const remoteHistory: RemoteHistoryConfig = {
  mode: 'remote',
  serverUrl: process.env.ZEN_SERVER_URL || 'https://zen-reporter.internal',
  apiKey: process.env.ZEN_SERVER_API_KEY,
  projectId: 'frontend-e2e',
};
```

> **Interactive Generator**: You can also tune these options visually! Click **Config Generator** at the bottom of the Zen Reports dashboard sidebar to adjust settings interactively and copy the exact TypeScript or JavaScript configuration snippet. The modal reflects the configuration of the currently selected run when a report is loaded; when no report has been generated yet (no runs, missing `outputDir`), it falls back to the project Zen config file (`zen.config.ts`/`.js`) so the modal still shows your configured values instead of built-in defaults. In remote mode, the generator surfaces `serverUrl` and `apiKey` as environment-variable guidance (`ZEN_SERVER_URL`, `ZEN_SERVER_API_KEY`) — credentials are never hardcoded into the config — and emits them as `process.env.*` references in the snippet. `projectId` is an editable field; leaving it blank falls back to `ZEN_PROJECT_ID`. The **Connection & Uploads** section exposes `timeoutMs`, `uploadTimeoutMs`, and `maxAttachmentSizeBytes`, each emitted only when it differs from its default. In **Local SQLite (customizable)** mode, **Project & Storage Settings** opens automatically when selected from the dropdown (and starts collapsed on modal load), exposing `projectId`, `dbFilename`, `windowSize`, and `maxRuns`.

---

## Configuration Options Reference

| Option              | Type                                       | Default                                             | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :------------------ | :----------------------------------------- | :-------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outputDir`         | `string`                                   | `"zen-report"`                                      | Directory where the report bundle, media attachments, and SQLite database are saved. **Must resolve inside the project working directory (`process.cwd()`).** Values that resolve outside cwd (absolute paths, `../` escapes, symlink targets) are rejected with a warning and fall back to `"zen-report"`. For CI, upload the `zen-report/` directory as a build artifact (e.g. `actions/upload-artifact`) rather than pointing `outputDir` at a remote location.                                                                                                                                                                                                                                                                                           |
| `projectName`       | `string`                                   | _derived from the consumer's `package.json` `name`_ | Project title displayed in the dashboard navigation header. When unset, derived from the consumer project's `package.json` `name`, falling back to the directory name, then the runner-specific project name, and finally `"Test Automation Project"`. Scoped or placeholder package names are skipped in favor of the directory name.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `testRunName`       | `string`                                   | `"Test Run #{N}"`                                   | Dynamic run title displayed in the top bar. `{N}` is dynamically replaced with the monotonic run sequence number derived from the most recent run in `history.db`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `testEnvironment`   | `string`                                   | `"Not configured"`                                  | Target environment label for the run (e.g. `staging`, `prod`). Works in all history modes. The `ZEN_REPORT_ENV` environment variable takes precedence when set (useful for per-run overrides in CI); otherwise this option applies as the permanent default. Recorded in the run summary and execution history, and always shown in the dashboard's **Test Run Info** strip.                                                                                                                                                                                                                                                                                                                                                                                 |
| `theme`             | `'Bamboo' \| 'Lotus' \| 'Oasis'`           | `"Bamboo"`                                          | Initial color theme applied to the web dashboard. Unrecognized or legacy theme names safely fall back to `"Bamboo"` and trigger a dashboard toast notice.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `darkMode`          | `'system' \| 'light' \| 'dark' \| boolean` | `'system'`                                          | Initial dark/light mode: `'system'` follows the OS preference, `'dark'`/`true` forces dark, `'light'`/`false` forces light                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `singleSummaryFile` | `boolean`                                  | `false`                                             | When `true`, generates a standalone `summary.html` and `summary.json` file designed for executive summaries and CI artifact attachments.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `minimalReport`     | `boolean`                                  | `false`                                             | When `true`, disables history tracking and suppresses analytical charts (Trends, Insights, Projects) for an ultra-lean report.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `enableHistory`     | `'auto' \| boolean`                        | `"auto"`                                            | Simple history switch. `"auto"` (default) and `true` both record runs to the local SQLite database (`history.db`) via the built-in `node:sqlite` engine; `false` disables history.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `history`           | `HistoryConfig`                            | _unset_                                             | Advanced history configuration: `true`, `false`, `{ mode: 'local', ... }`, `{ mode: 'remote', ... }`, or `{ mode: 'off' }`. Takes precedence over `enableHistory` when both are set. See History Configuration Details below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `consoleProgress`   | `'auto' \| 'line' \| 'dot' \| boolean`     | `"auto"`                                            | Terminal execution ticker style. `"auto"` chooses `line` in interactive TTY sessions and `dot` in non-interactive CI environments.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `openAutomatically` | `'always' \| 'never' \| 'on-failure-only'` | `"never"`                                           | Controls whether to automatically open the report in a web browser upon test completion.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `systemNotices`     | `string[]`                                 | _unset_                                             | Custom environment notices, CI runner announcements, or operational alerts displayed as system-scoped notices in the Notification Center. Prefix a notice with `error:`, `warning:`, or `info:` to set its severity in the report; unprefixed notices are categorized by keyword (`unreachable`/`failed` render as warnings).                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `errorLog`          | `boolean`                                  | `true`                                              | Writes a JSONL error log (`<outputDir>/zen-reports-errors.jsonl`) when warnings or errors occur during report generation or remote upload. Overwritten per run; can also be toggled via `ZEN_REPORTS_ERROR_LOG`. See [Error Logging](error-logging.md) for entry format, stages, redaction, and size limits.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `coverage`          | `CoverageConfig \| boolean`                | _unset_                                             | Optional code coverage settings (`enabled`, `formats`, `outputDir`, `include`, `exclude`, `thresholds`, `reportPath`). When enabled, attaches `coverage-final.json` (or Vitest/Playwright V8 coverage) to the run and syncs it to SQLite / Zen Server after `saveRun`. `outputDir` and `reportPath` must resolve inside `process.cwd()`. Note: in Phase 1 only `lines` and `statements` are measured (`functions` and `branches` are Phase 2 and `null`, so `thresholds.functions` / `thresholds.branches` are currently no-ops); for Vitest, configure `provider: 'custom'` and `customProviderModule: '@zen-reports/zen-coverage/vitest'` under `test.coverage` (stock `provider: 'v8'` emits Istanbul JSON instead of canonical `CoverageReportPayload`). |

> `packageManager` appears in the resolved configuration but is auto-detected from the project — it is not a user-facing option.

### History Configuration Details (`history`)

**Local** (default engine — all fields optional):

```ts
history: {
  mode: 'local', // optional; local is the default
  projectId: 'frontend-e2e', // optional; derived deterministically from projectName when unset
  dbFilename: 'history.db', // optional; SQLite database filename inside <outputDir>; default 'history.db'
  maxRuns: 1000, // optional; retention: max runs kept in database (0 = unlimited); default 1000
  windowSize: 50, // optional; max runs embedded into the static HTML report; default 50
}
```

**Remote** (Remote Zen Server / Team Hosting, multi-cloud — `mode`, `serverUrl` (or `ZEN_SERVER_URL`), `apiKey` (or `ZEN_SERVER_API_KEY`), and `projectId` (or `ZEN_PROJECT_ID`) required for ingestion):

```ts
history: {
  mode: 'remote',
  serverUrl: process.env.ZEN_SERVER_URL || 'https://zen-reporter.internal',
  apiKey: process.env.ZEN_SERVER_API_KEY, // required; project-scoped or read-only API key
  projectId: 'frontend-e2e', // required for ingestion (or via ZEN_PROJECT_ID); scopes remote queries
  runId: process.env.GITHUB_RUN_ID, // optional; idempotency key; auto-detected from CI env vars if omitted
  fallbackToLocal: true, // optional; default true — keeps a local SQLite copy when the server is unreachable
  timeoutMs: 10000, // optional; default 10000 ms — read queries use it directly; the ingestion POST gets a 30s floor
  uploadTimeoutMs: 300000, // optional; default max(timeoutMs, 300000) ms (or a valid presign uploadTimeoutMs hint capped at 1h and never below timeoutMs) — bounded timeout for binary attachment PUT uploads; must be positive and finite
  maxAttachmentSizeBytes: 200 * 1024 * 1024, // optional; default 200 MiB — larger attachments are skipped and surfaced as warning notices instead of uploaded
}
```

**`runId` resolution (idempotency key):** the server de-duplicates runs by `runId`. When it is not set explicitly, the following are tried in order:

1. `runId` from the config (shown above)
2. `process.env.ZEN_REPORTER_RUN_ID` — portable variable you can export in any CI (Jenkins, Bitbucket, GitLab, CircleCI, …), since `GITHUB_RUN_ID` only exists in GitHub Actions
3. `process.env.GITHUB_RUN_ID` — set automatically by GitHub Actions
4. a deterministic ID derived from the run's start time, run name, and shard index

> **Warning — hard-coding `runId` overwrites earlier runs.** The server upserts on `runId`, so reusing the _same_ constant for different executions replaces the earlier run's row and its attachment records in remote history — only the latest run remains. CI run ids (`GITHUB_RUN_ID`, `ZEN_REPORTER_RUN_ID`, or an explicit `runId` config) are slugified and used as a _prefix_; the slugified run name and shard suffix are always appended, so different suites or shards within one CI run stay distinct runs. A fixed value such as `ZEN_REPORTER_RUN_ID=nightly-e2e` therefore deliberately produces a rolling "latest run only" record per suite/environment. To keep full history, leave `runId` unset so the deterministic timestamped ID is used.
> `projectId` works the same way in both engines: the config value falls back to `process.env.ZEN_PROJECT_ID`.
>
> **Why set it for local history?** When no `projectId` is configured, a deterministic `projectId` is derived from the resolved project _name_ (slugified). Renaming the repository or the `name` field in `package.json` would derive a new `projectId` and split one project's history across two entries in the dashboard filter. Setting an explicit `projectId` (or exporting `ZEN_PROJECT_ID`) gives the project a stable key that survives a rename. A `projectId` also scopes local analytics (flaky, slowest, regressions, spec files, tests, and trends) to that project; when local history is enabled without an explicit one, the CLI prints an advisory recommending it.
> `apiKey` is required for remote mode — without it, ingestion requests carry no `Authorization` header and are rejected by the server. Both ingestion and the CLI browsing commands (`zr show --remote`, `zr history report --remote`, `zr history runs --remote`, `zr history upload`) resolve it from the config value or the `ZEN_SERVER_API_KEY` environment variable.
>
> **Fail-fast validation:** the reporters check the history configuration before the test run starts and abort with an error when remote mode is missing a required value (`apiKey` or `projectId`/`ZEN_PROJECT_ID`), instead of finishing the tests and failing ingestion at the end. This check is skipped when history tracking is disabled (e.g. `minimalReport: true`), since remote ingestion would not run anyway. A runtime ingestion failure is surfaced as a **warning** when `fallbackToLocal` is enabled (the run is preserved in local SQLite storage), or as an **error** when no local fallback is available or the local write itself fails.

**Disabled**:

```ts
history: {
  mode: 'off';
}
```

When history is disabled for a run, any previously recorded runs remain browsable in the Quick Switch menu and Run Switcher modal, with a notice indicating that the current run is not in history.

**Precedence rules:**

- `history` takes precedence over `enableHistory` when both are set.
- `minimalReport: true` forces history off regardless of either.

---

## Deep Dive: Key Configuration Areas

### 1. Visual Themes & Dark Mode

Zen Reports provides three nature-inspired color themes crafted for data clarity:

- **`Bamboo`** (Default): Crisp, calm emerald green and slate neutrals.
- **`Lotus`**: Warm plum, deep indigo, and vibrant lime accents.
- **`Oasis`**: Electric blue, ultramarine, and deep navy tones.

```ts
export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        theme: 'Oasis',
        darkMode: true, // Force dark mode on first visit
      },
    ],
  ],
});
```

`darkMode` is a tri-state option with legacy boolean support: `'system'` (the default) follows the OS preference, `true` (or `'dark'`) forces dark, and `false` (or `'light'`) forces light. Omitting the option is equivalent to `'system'`.

_Note_: User theme and mode toggles in the browser are persisted in browser `localStorage`, so a per-browser preference is remembered across visits and overrides the configured initial values.

---

### 2. Terminal Progress & Console Output

Zen Reports provides sleek console progress tickers during test execution:

- **`'auto'`** (Default): Automatically displays a live updating single-line status bar (`line`) in interactive TTY terminals, and a minimal dot indicator (`dot`) in CI pipelines.
- **`'line'`**: Interactive multi-metric single-line progress bar showing active workers, current percentage, and live pass/fail counts.
- **`'dot'`**: Lightweight dot streamer (`.` for pass, `F` for fail, `S` for skip) optimized for CI build logs.
- **`false`**: Completely suppresses console progress indicators during test execution (final summary table is still printed upon completion).

```ts
export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        consoleProgress: process.env.CI ? 'dot' : 'line',
      },
    ],
  ],
});
```

---

### 3. Historical Tracking & Storage Engines

#### Local SQLite Mode (Default)

By default, Zen Reports records cross-run execution metrics and media references into an embedded SQLite database (`history.db`) inside your `outputDir` using Node's built-in `node:sqlite` engine. It requires zero external database servers:

```ts
export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        enableHistory: 'auto', // Records to <outputDir>/history.db
      },
    ],
  ],
});
```

The simple switch semantics:

- **`"auto"`** (Default): Records to local SQLite; failures are logged as warnings and never fail the run.
- **`true`**: Same as `"auto"` — history is recorded to local SQLite via Node's built-in `node:sqlite`, with no additional packages required.
- **`false`**: No history is written.

For custom local paths, retention, or embedded-report window size, use the `history` object shown in History Configuration Details above.

#### Remote Zen Server / Team Hosting Mode

For distributed teams or enterprise multi-shard architectures, Zen Reports can stream run telemetry directly to a centralized `@zen-reports/zen-server` backed by PostgreSQL and Cloud Object Storage (S3 / GCS / Azure).

> **Note on `@zen-reports/zen-server`**:
> `@zen-reports/zen-server` is an optional backend service maintained in a separate repository ([zen-reports/zen-server](https://github.com/zen-reports/zen-server)) under the restrictive Functional Source License ([FSL-1.1-MIT](https://github.com/zen-reports/zen-server/blob/main/LICENSE)). For single-developer and standard CI setups, Zen Reports' default embedded SQLite mode requires zero external infrastructure and is fully MIT-licensed.

```ts
export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        history: {
          mode: 'remote',
          serverUrl: process.env.ZEN_SERVER_URL || 'https://zen-reporter.internal',
          apiKey: process.env.ZEN_SERVER_API_KEY,
          projectId: 'frontend-e2e',
        },
      },
    ],
  ],
});
```

#### Failure, Fallback & Re-upload Behavior

Zen Reports guarantees that history writing never breaks report or HTML generation. The failure paths below are all best-effort and surface as warnings plus report system notices.

**Remote mode fallback (`fallbackToLocal`, default `true`)**

When `mode: 'remote'`, the reporter uploads attachments to object storage via presigned URLs and streams the run payload to the ingestion endpoint. If ingestion fails (server unreachable, timeout, missing or invalid API key, or rejected upload):

1. A console warning is emitted: `Remote history ingestion failed; falling back to local SQLite store.`
2. The full run is saved to the local SQLite `history.db` instead, with `autoMigrate: false` — adjacent legacy `runs/*.jsonl` files are never imported by a fallback write (run `npx zr history migrate` explicitly if you want them).
3. A system notice is added to the report: `Remote history ingestion server unreachable or rejected upload. Execution history was preserved in local SQLite storage.`

With `fallbackToLocal: false`, no local copy is kept and the failure is logged instead. In both cases the run itself still completes and the report is generated normally.

##### Local SQLite write failure (pending-runs sidecar)

Local writes retry up to 3 times with linear backoff to absorb transient database locks. If all attempts fail:

1. The run payload is preserved as a pending-runs sidecar file: `<outputDir>/pending-runs/<runId>.json`.
2. A system notice is added: the run was not saved to execution history yet and will be re-added on the next successful history write.

On the next successful local write, every pending sidecar file is re-hydrated into `history.db` (remote-mode payloads likewise skip legacy JSONL auto-migration), the file is deleted, and a `Rehydrated pending run "..." into execution history.` notice is recorded in the next run's history record.

##### Re-uploading fallback runs to the remote server

Runs preserved in the local fallback remain fully queryable in `history.db` and in `history.json` (rebuildable via `npx zr history report`). To catch them up with the remote server once it is reachable again:

- `npx zr history upload` (or the `npx zr` wizard → History → **Upload**) lists local runs in a table; you select serial numbers, ranges, or `all`, and the selected runs are re-ingested to the configured remote server.
- You are asked whether to delete the uploaded runs from the local SQLite after a successful upload (default: keep them).
- Server URL, API key, and project ID are resolved from flags → environment variables (`ZEN_SERVER_URL`, `ZEN_SERVER_API_KEY`, `ZEN_PROJECT_ID`) → Zen config file history config, with interactive prompts as a last resort (see [CLI reference](cli.md)).

---

### 4. Standalone Executive Summary (`summary.html`)

When `singleSummaryFile: true` is enabled, Zen Reports generates an independent, self-contained `summary.html` in your `outputDir`:

- **Ultra-compact file size**: Single lightweight HTML file containing key KPIs, pass rates, duration, and top failures without historical runs or full suite trace attachments.
- **Streamlined executive header**: Hides multi-run switching dropdowns ("Switch Run") since historical runs are not embedded in standalone summaries.
- **Persistent inline notifications**: Directly surfaces run-scoped configuration notices and system alerts (`systemNotices`) in a prominent banner atop the Overview, with a shortcut keycap <kbd>O</kbd> to inspect the Notification Center.
- **Perfect for CI/CD integrations**: Attach it as a GitHub Actions Job Summary, GitLab artifact, or embed it in automated Slack / email notifications.

```ts
export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        singleSummaryFile: true,
      },
    ],
  ],
});
```

---

### 5. System Notices & Operational Alerts (`systemNotices`)

Zen Reports allows test platforms, DevOps leads, and CI pipelines to broadcast environmental notices or operational alerts directly to developers through the report's Notification Center (<kbd>O</kbd>):

```ts
export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        systemNotices: [
          // 1. CI / Runner Infrastructure Context
          `Running on AWS Spot instance (${process.env.RUNNER_NAME || 'agent-1'}) with worker memory limits.`,

          // 2. Ephemeral or Degraded Test Environments
          'Staging cluster maintenance: Payment gateway sandbox is operating in mock mode.',

          // 3. Framework or Deprecation Announcements
          'Notice: Legacy @company/auth-fixture is deprecated; migrate to v2 by end of month.',
        ],
      },
    ],
  ],
});
```

- **Scope & Badge**: Emitted with a distinct purple `SYSTEM` badge to differentiate from run-scoped configuration warnings.
- **Persistence**: Persisted to SQLite (`history.db`) alongside the test run, so teams can review environmental caveats when inspecting past runs.

---

### 6. Executor Tracking (automatic)

Every recorded run captures _who_ (or which CI actor) executed it. The executor name and email are resolved automatically — no configuration key is required — in the following order:

1. `ZEN_EXECUTOR_NAME` / `ZEN_EXECUTOR_EMAIL` — portable env vars you can export in any CI.
2. Common CI env vars: `GITHUB_ACTOR`, `GITLAB_USER_NAME`, `BUILD_REQUESTEDFOR` (name) and `GITLAB_USER_EMAIL`, `BUILD_REQUESTEDFOREMAIL` (email).
3. `git config user.name` / `git config user.email` from the repository.
4. The OS username (name only; email stays unset when not resolvable).

The resolved executor is:

- stored in `history.db` (`executor_name` / `executor_email` columns on `history_runs`),
- shown in the dashboard header as an **Executed by** chip (next to the run metadata strip),
- included in the terminal summary header block (as an `Executed by: Jane <jane@example.com>` line), and
- surfaced in `zr history` runs tables, `zr history clean` selection, and `zr history upload` listings.

### 7. Run Environment Tracking (automatic)

Every recorded run captures _where_ it was executed and _which_ environment it targeted:

- **`executionEnvironment`** — derived automatically from the standard `CI` environment variable: `'ci'` when `CI` is set, otherwise `'local'`. Stored in execution history (`history.db` locally, or on the remote server), part of the run summary, and shown in the dashboard header as an execution environment chip (cloud icon for `CI`, monitor icon for local).
- **`testEnvironment`** — a root-level option available in **all** history modes (local, remote, or off). Precedence: `ZEN_REPORT_ENV` environment variable (run-scoped override) → `testEnvironment` config option (permanent default) → default `"Not configured"`. Part of the run summary — so the dashboard's **Test Run Info** strip always shows it, including `Not configured` when nothing is set — and persisted in execution history for historical runs.

> When neither is set, the run records `testEnvironment: 'Not configured'`, which the dashboard shows to signal that the value can be configured.

---

## Keeping Options in a Separate File

When the options object grows — most commonly with remote history and its credentials — move it into a dedicated `zen.config.ts` (or `zen.config.js`) file and keep the test runner config lean. The reporter auto-discovers this file: on startup it probes for `zen.config.ts` and `zen.config.js` starting in the same directory as your test runner config file (`playwright.config.ts` or `vitest.config.ts`), and merges the first one found into the resolved options.

Because the config file is JavaScript/TypeScript, it can read environment variables, use comments, and compute values — so credentials never need to be hardcoded:

```ts
// zen.config.ts
import { defineConfig } from '@zen-reports/zen-reporter-playwright';

export default defineConfig({
  outputDir: 'zen-report',
  projectName: 'Web App E2E',
  testRunName: `CI Build #${process.env.GITHUB_RUN_NUMBER || 'Local'}`,
  testEnvironment: 'staging',
  singleSummaryFile: true,
  history: {
    mode: 'remote',
    serverUrl: process.env.ZEN_SERVER_URL || 'https://zen-reporter.internal',
    apiKey: process.env.ZEN_SERVER_API_KEY,
    projectId: 'frontend-e2e',
  },
});
```

`defineConfig` is an identity helper exported by `@zen-reports/zen-reporter-playwright` and `@zen-reports/zen-reporter-vitest`: it returns the object unchanged and only adds typing and editor autocomplete. In plain `zen.config.js` files you can omit it and use either ESM (`export default { ... }`) or CommonJS:

```js
// zen.config.js (CommonJS)
module.exports = {
  projectName: 'Web App E2E',
  theme: 'Oasis',
};
```

No change to `playwright.config.ts` is required — keep only the options you want visible inline in the tuple:

```ts
export default defineConfig({
  reporter: [['@zen-reports/zen-reporter-playwright', { theme: 'Oasis' }]],
});
```

Rules:

- **Precedence is field-by-field**: inline options in the test runner reporter configuration win over the discovered `zen.config.*` file, which wins over built-in defaults. Only fields you omit inline are filled from the file.
- **Probe order**: within each directory, the first existing file wins — `zen.config.ts`, then `zen.config.js`.
- **Discovery walks up**: the probe starts in the directory of the test runner config file and walks up the parent directories towards the current working directory (inclusive), so a monorepo workspace-root config is found even when the runner config lives in a sub-project. No global locations are probed.
- **Fail loudly**: a malformed config file (a module that fails to load, or anything other than a plain object) aborts the run with a clear error — the file is never silently ignored.
- **Plain object only**: the file must default-export a plain object of options — no functions, no top-level `await`. Code config files are evaluated at load time, the same trust boundary as your test runner config.

### Explicit config file selection

**`ZEN_CONFIG_FILE`** is the explicit escape hatch: it replaces discovery entirely and loads exactly the file you point it at (resolved against the working directory). Use it when the config lives somewhere auto-discovery would never find. A missing file is a hard error.

```bash
ZEN_CONFIG_FILE=./config/zen.prod.ts npx playwright test
ZEN_CONFIG_FILE=./config/zen.prod.ts npx vitest run
```

Inline reporter options still win over the config file.

### Multiple config presets in `zen.config.ts`

Because `zen.config.ts` is evaluated as TypeScript at runtime, you can keep multiple presets (e.g., default, history disabled, minimal report mode, or remote history) in a single file and select one with an environment variable:

```ts
// zen.config.ts
import { defineConfig, type ZenConfig } from '@zen-reports/zen-reporter-playwright';

const base: ZenConfig = {
  projectName: 'Web App E2E',
  theme: 'Bamboo',
  history: { mode: 'local', windowSize: 100 },
};

const presets: Record<string, ZenConfig> = {
  default: base,
  'no-history': {
    ...base,
    history: { mode: 'off' },
  },
  minimal: {
    ...base,
    minimalReport: true,
  },
  remote: {
    ...base,
    theme: 'Oasis',
    history: {
      mode: 'remote',
      serverUrl: process.env.ZEN_SERVER_URL,
      apiKey: process.env.ZEN_SERVER_API_KEY,
      projectId: 'frontend-e2e',
    },
  },
};

const mode = process.env.ZEN_MODE ?? 'default';

if (!(mode in presets)) {
  throw new Error(`Unknown ZEN_MODE "${mode}". Available: ${Object.keys(presets).join(', ')}`);
}

export default defineConfig(presets[mode]);
```

```bash
ZEN_MODE=no-history npx playwright test
ZEN_MODE=remote npx vitest run
```

### Key Validation & Misspelling Suggestions

When resolving reporter configuration, unexpected or misspelled properties are validated against recognized schema keys. If a key is unrecognized, a warning notice is emitted indicating the closest matching key using Levenshtein distance:

```text
[Zen Reports Warning] Unknown configuration key "thme". Did you mean "theme"?
```

These configuration warnings are surfaced in the terminal, recorded in the report summary, and displayed inside the Notification Center on the dashboard.

### Inline import (optional)

You can also import the options module directly into the test runner config and pass it as inline reporter options. Inline options win field-by-field over the auto-discovered config file, so this is only useful when you want to compose the config from multiple modules:

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';
import zenOptions from './zen.config';

export default defineConfig({
  reporter: [['@zen-reports/zen-reporter-playwright', zenOptions]],
});
```

With auto-discovery in place, wiring the import manually is no longer required — a `zen.config.ts` next to the runner config (or anywhere up the directory tree towards the working directory) is picked up automatically.

---

## Production Recipes

### Environment-Based Presets (`ZEN_MODE`)

For teams that switch between local, minimal, and remote-history configurations across local dev and CI, define named presets inside a single `zen.config.ts` and select them with an environment variable (e.g., `ZEN_MODE=remote`). See [Multiple config presets in `zen.config.ts`](configuration.md#multiple-config-presets-in-zenconfigts) for the full example.

### 1. CI / GitHub Actions Pipeline

Optimized for automated build environments: non-interactive progress, no auto-open, standalone summary enabled for job artifacts:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        outputDir: 'zen-report',
        projectName: 'Web App E2E',
        testRunName: `CI Build #${process.env.GITHUB_RUN_NUMBER || 'Local'}`,
        consoleProgress: 'dot',
        openAutomatically: 'never',
        singleSummaryFile: true,
      },
    ],
  ],
});
```

### 2. Local Developer Ergonomics

Optimized for local test iteration: opens the browser automatically only when tests fail, and displays a rich interactive terminal progress bar. `darkMode` is omitted so the dashboard follows the OS preference:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        projectName: 'Local Dev Suite',
        consoleProgress: 'line',
        openAutomatically: 'on-failure-only',
        theme: 'Bamboo',
      },
    ],
  ],
});
```

### 3. Lightweight / Minimal Mode

For quick unit or smoke test runs where historical data and secondary analytics tabs are not needed:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        minimalReport: true, // Disables history and hides Trends/Insights tabs
        consoleProgress: 'line',
      },
    ],
  ],
});
```
