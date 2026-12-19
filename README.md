# Zen Reports

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Beautiful test execution reports for Playwright and Vitest.

[🚀 Live Demo](https://zenreports.dev/demo) | [📚 Documentation](https://zenreports.dev/docs) | [🐛 Report an Issue](https://github.com/zen-reports/zen-reports/issues)

> **Pre-Release Notice**: These packages are currently under active development and have **not been published to npm yet**. Direct installation and consumption in external projects is not possible at this time. Please do not attempt to install or consume `@zen-reports/*` packages prematurely until an official initial release is announced.
>
> **Continuation Notice**: This project is the official continuation and evolution of [`apatelia/zen-reporter`](https://github.com/apatelia/zen-reporter), now developed under the [`zen-reports`](https://github.com/zen-reports) organization as a modular multi-package monorepo centered around `@zen-reports/zen-reporter-playwright`.

Zen Reports transforms Playwright's raw test results into an interactive, visually stunning dashboard. It provides a clean, modern interface for exploring test suites, analyzing pass/fail rates, and diving into individual test failures with full step-by-step execution traces, source code snippets, syntax highlighting, and error stacks.

Light mode:

![Dashboard Overview - Light Mode](https://raw.githubusercontent.com/zen-reports/zen-reports/main/docs/screenshots/light-mode.png)

Dark mode:

![Dashboard Overview - Dark Mode](https://raw.githubusercontent.com/zen-reports/zen-reports/main/docs/screenshots/dark-mode.png)

## Features

- **High-Level Test Dashboard**: Visual summary metrics featuring pass rate radial indicators (with dual-tone arcs and flakiness warnings when tests pass via retries), executive diagnostics row (Parallel Speedup ratio with time saved vs serial effort, Test Speed & Consistency showing median pace and P95 outlier horizons, and Worker Utilization showing active workload execution versus idle bottleneck wait), test run details (duration, test environment, Git branch & commit hash with one-click copy and toast notifications, projects, suites, test counts, worker threads, Playwright version, operating system), a **Run on** chip in the header showing where the run was executed (`CI` or local), and calculation tooltips.
- **Header Run Switcher**: Quick-switch dropdown in the top navigation bar (press `Q`) to seamlessly toggle between recent historical runs without leaving the active view, complemented by the full historical run switcher modal (`/`).
- **Per-Project Execution Analytics**: Detailed status bar charts, volume and coverage distribution, and project detail cards comparing Playwright project profiles.
- **Suite & Spec File Explorer**: Interactive, searchable tree view container for nested `describe` suites with collapsible nodes, bulk expand/collapse controls, retry badges, test case cards, and paginated spec file summary tables.
- **Deep-Dive Failure Analysis**: Detailed root cause analysis with two grouping modes (file grouping and error signature clustering to group identical root causes into Shared Issue clusters), step-by-step execution traces with target indicators (`▶`), source code snippets with syntax highlighting, diff stack traces (`Expected` vs `Received`), and retry attempt tabs (`Run`, `Retry #1`).
- **Visual Regression Diff Viewer**: Built-in side-by-side snapshot comparison for visual regression testing, allowing interactive comparison of `actual`, `expected` (baseline), and overlay `diff` image attachments.
- **Execution History Archiving**: Archive historical test runs with details on run metadata, execution modes (`Parallel, N workers` vs `Serial`), wall-clock duration, pass/fail ratios, and automated quality ratings (`Excellent`, `Needs improvement`, `Critical`).
- **File & Test Case History**: Dedicated **File History** and **Test History** views to analyze long-term spec file stability, individual test case pass/fail rates, run counts, average execution durations, date-range filtering, and text search across historical runs.
- **Export to CSV**: Lightweight, UTF-8 CSV exporter for all report tables (Files, History, Insights). Respects active filters/date ranges and exports un-paginated full datasets for easy data sharing and external analysis.
- **Visual Quality Trends**: Track pass rate percentages over time, multi-project sequential effort duration trends per project profile, and step category composition trends across historical runs. Each trend component features interactive hover tooltips, synchronized row highlighting, contextual diagnostic guides, and expandable data tables with Git branch/commit metadata and CSV export.
- **Dual History & Multi-Cloud Architecture**:
  - **Local Mode (SQLite & Disk)**: Single-developer and local CI environments store execution history in embedded SQLite (`history.db`) and artifacts on disk.
  - **Remote Zen Server / Team Hosting Mode (Postgres & Multi-Cloud Object Storage)**: Optional ingestion server ([`@zen-reports/zen-server`](https://github.com/zen-reports/zen-server), maintained in a separate repository under the [FSL-1.1-MIT](https://github.com/zen-reports/zen-server/blob/main/LICENSE) license) streaming test runs into PostgreSQL with direct binary uploads via presigned URLs to **AWS S3** (or MinIO/R2), **Google Cloud Storage (GCS)**, and **Microsoft Azure Blob Storage**.
- **DuckDB-Powered Test Intelligence**: Embedded analytics engine for advanced test suite intelligence:
  - **Flaky Intelligence**: Detect tests fluctuating between pass and fail across historical runs.
  - **Regression Tracking**: Identify tests that previously passed but regressed to failed in the latest run.
  - **Slowest Tests Analysis**: Rank top slowest test cases by average execution duration across runs.
  - **P95 Duration & Latency**: Analyze 95th percentile completion thresholds per project profile.
- **Core Platform Capabilities**:
  - **Notification Center**: Built-in notification center accessible from the sidebar footer alerting you to configuration fallbacks, environment warnings, and system notices across active and historical runs.
  - **Interactive Configuration Generator**: Built-in visual configuration generator accessible right from the sidebar footer. Easily adjust reporter options, explore history modes (Local SQLite vs Remote Zen Server / Team Hosting), preview syntax-highlighted configuration diffs in real-time with modified property indicators, and copy directly to `playwright.config.ts` or `playwright.config.js`.
  - **Keyboard Navigation & Hotkeys**: Full single-key shortcuts for rapid dashboard navigation (`1-8` for tabs, `[`/`]` for cycling, `/` for run switcher, `q` for the quick run switcher menu, `o` for notifications, `x`/`s` for expanding/collapsing suites & failures, `f` for search focus, `p`/`n` for table & attachment pagination, `d` for dark mode, `t` for themes, `r` for back-to-top, and `?` for the interactive cheat-sheet). See the complete [Keyboard Shortcuts Guide](docs/keyboard-shortcuts.md).
  - **Themes & Dark Mode**: Multiple design themes (`Bamboo`, `Lotus`, `Oasis`) with light, dark, and auto system mode toggles (following OS preferences), built with WCAG-compliant color tokens and configurable default states.
  - **Self-Contained Report Bundle Output**: Generates an interactive HTML dashboard (`index.html`) backed by local SQLite execution history (`history.db`) and test attachments (`attachments/`) for easy CI/CD artifact storage. Optionally creates a lightweight standalone `summary.html` dedicated to executive dashboards.

> **Note**: Designed and built with AI pair-programming tools; fully tested, maintained, and quality-assured by human hands.

---

> **Compatibility**: Zen Reports is designed for standard Playwright test suites and does not support BDD-styled tests (e.g. Cucumber / `playwright-bdd`).

## Prerequisites

Zen Reports requires an Active or Maintenance LTS release of **Node.js**:

- **Node.js 24.x** (`>= 24.0.0` for built-in `node:sqlite` database support)
- **Node.js 24.x** (LTS)
- **Node.js 26.x** (Current / LTS)

Odd-numbered interim versions (e.g., 23.x, 25.x) are unsupported.

## Installation

```bash
# Playwright
npm install -D @zen-reports/zen-reporter-playwright @zen-reports/zen-cli

# Vitest
npm install -D @zen-reports/zen-reporter-vitest @zen-reports/zen-cli
```

---

## Configuring Zen Reports in Playwright

Add `@zen-reports/zen-reporter-playwright` to your `playwright.config.ts` (or `playwright.config.js`):

### Playwright Basic Configuration

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: '@zen-reports/zen-reporter-playwright',
});
```

### Playwright Custom Configuration

You can customize Zen Reports using Playwright's reporter tuple syntax:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [
    [
      '@zen-reports/zen-reporter-playwright',
      {
        outputDir: 'zen-report', // Output directory for reports and SQLite history
        projectName: 'My E2E Project', // Project name displayed in top navigation bar
        theme: 'Bamboo', // Initial visual theme: 'Bamboo' | 'Lotus' | 'Oasis'
      },
    ],
  ],
});
```

> ⚙️ **Full Configuration Guide**: For all available options (`singleSummaryFile`, `minimalReport`, `enableHistory`, `consoleProgress`, `openAutomatically`), production recipes, and remote Zen Server setup, see the [Configuration Guide](docs/configuration.md).
>
> 💡 **Visual Config Generator**: You can also configure all options interactively in the web dashboard! Click **Config Generator** at the bottom of the sidebar to tune settings and copy the generated snippet directly into your config file. When a report is loaded the modal reflects the configuration of the currently selected run; when no report has been generated yet (no runs, missing `outputDir`) it falls back to the project Zen config file (`zen.config.ts`/`.js`) so your configured values are shown instead of built-in defaults.

### Report Output Structure

When executed, Zen Reports generates a self-contained report folder (default: `zen-report/`) with the following directory structure:

```text
zen-report/
├── index.html        # Main interactive HTML dashboard interface
├── summary.html      # Optional standalone executive summary dashboard (when singleSummaryFile: true)
├── summary.json      # Optional pruned executive summary dataset (when singleSummaryFile: true)
├── history.db        # SQLite history database tracking all historical runs, test executions & metrics
├── attachments/      # Extracted test attachments (screenshots, videos, trace files, text logs)
└── runs/             # (Legacy / JSONL mode) Historical per-run JSONL execution logs
```

> **Note**: To ensure historic trends, run logs, and media attachments render correctly, archive or publish the complete `zen-report/` directory in your CI/CD pipeline artifacts. SQLite (`history.db`) is used by default for local execution history; legacy `.jsonl` runs can be migrated seamlessly using `npx zr history migrate --clean`.

---

## Configuring Zen Reports in Vitest

Add `@zen-reports/zen-reporter-vitest` to the `reporters` array in your `vitest.config.ts`:

### Vitest Basic Configuration

```ts
import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from '@zen-reports/zen-reporter-vitest';

export default defineConfig({
  test: {
    reporters: [new ZenVitestReporter()],
  },
});
```

### Vitest Custom Configuration

The Vitest reporter accepts the exact same option keys as the Playwright reporter — full parity with the shared configuration engine: inline options win field-by-field over an optional `zen.config.ts`/`zen.config.js` discovered next to `vitest.config.ts`. You can pass options inline via a reporter instance, or move them into a `zen.config.ts` file — which can read environment variables:

```ts
import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from '@zen-reports/zen-reporter-vitest';

export default defineConfig({
  test: {
    reporters: [
      'default',
      new ZenVitestReporter({
        outputDir: 'zen-report', // Output directory for reports and SQLite history
        projectName: 'My Component Project', // Project name displayed in the dashboard
        theme: 'Bamboo', // Initial visual theme: 'Bamboo' | 'Lotus' | 'Oasis'
      }),
    ],
  },
});
```

Vitest tags (`it('name', { tag: 'smoke' })`) and `context.annotate` records are ingested into the report alongside everything the Playwright reporter captures.

> ⚙️ **Full Configuration Guide**: see the [Configuration Guide](docs/configuration.md) — all options apply to both reporters.

---

## Usage

### 1. Running Tests

Run your Playwright (`npx playwright test`) or Vitest (`npx vitest`) tests as usual. Zen Reports will stream live progress directly to your console (`line` mode in interactive terminals or `dot` mode in non-TTY environments) with intuitive retry tracking (`🔁 [RETRYING]`, `🔄 [FLAKY]`, `❌ [FAILED]`) and display a comprehensive ASCII summary table upon test completion (highlighting Status, Duration, Pass Rate, Total, Passed, Flaky, Failed, Timed Out, Interrupted, and Skipped counts):

```bash
# Playwright
npx playwright test

# Vitest
npx vitest
```

#### Running Tests in Shard Mode

Running tests across multiple shards in CI or locally? Follow our [Sharded Test Runs Guide](docs/sharding.md) to generate a single consolidated Zen Report and unified execution history across all shards.

### 2. Viewing the Generated Report

Launch the built-in report server to open the interactive dashboard in your browser using `npx zr show`:

```bash
npx zr show
```

### 3. Using the Interactive Configuration Generator

Zen Reports comes with an interactive, runner-aware Configuration Generator built right into the report dashboard — it emits a `playwright.config` snippet for Playwright reports and a `vitest.config` snippet for Vitest reports:

- **Launch from Sidebar**: Click the **Config Generator** button located at the bottom of the left navigation sidebar.
- **Inspect & Tune Settings**: Modify report options (project names, run title format patterns, initial theme, dark mode state, standalone summaries, console tickers, and local SQLite vs remote Zen Server history modes).
- **Remote History via Environment Variables**: When the remote Zen Server / Team Hosting history mode is selected, the connection fields (server URL, API key, project ID) render as read-only `process.env.*` references (`ZEN_SERVER_URL`, `ZEN_SERVER_API_KEY`, `ZEN_PROJECT_ID`) — the generated snippet reads these from the environment so connection values never get hardcoded into the config.
- **Track Modified Settings**: Changed settings from the currently active report configuration are highlighted with subtle indicator dots, and changed configuration lines in the preview panel are color-accented.
- **Copy Ready-to-Use Snippets**: Toggle between `playwright.config.ts` / `playwright.config.js` (or `vitest.config.ts` / `vitest.config.js` for Vitest reports) and click **Copy** to drop the new configuration straight into your codebase.

### 4. CLI Commands Reference (`zr`)

Zen Reports includes a built-in CLI executable (`npx zr`) for serving reports, querying historical test intelligence, and managing SQLite storage:

#### Interactive Menu Mode

Running `npx zr` without arguments in an interactive terminal launches a guided, menu-driven experience powered by `@clack/prompts`:

```bash
npx zr
```

- Navigate commands, history analytics, and database cleanups using arrow keys and `Enter`.
- Supports interactive table pagination (`Next 25`, `Show All`, `Export All to CSV`, `Finish & Back`).
- Press `Esc` at any sub-prompt to safely step back or exit.

#### Direct Command Execution (Non-Interactive / CI)

Run specific subcommands directly in scripts or CI/CD pipelines:

```bash
# Report & Environment
npx zr show                          # Launch local report server
npx zr show --remote                 # Launch report server backed by remote history
npx zr summary                       # Output Markdown summary for PR comments
npx zr env                           # Diagnostic environment details

# History Intelligence & Analytics
npx zr history                       # List historical runs (local)
npx zr history --remote              # List historical runs from remote server
npx zr history upload                # Upload local fallback runs to remote server
npx zr history flaky                 # List flaky tests
npx zr history slow --limit 10       # Top 10 slowest tests across runs
npx zr history trend                 # Historical pass rate trends over time
npx zr history flaky --export        # Export dataset to RFC 4180 CSV file

# SQLite Database Maintenance
npx zr history clean --keep 50       # Retain latest 50 runs, purging older runs
npx zr history vacuum                # Reclaim unused disk space with VACUUM
npx zr history migrate --clean       # Migrate legacy .jsonl runs into SQLite
```

> 📖 **Full CLI Documentation**: For all subcommands, interactive menu workflows, SQL query examples (`zr history query`), and complete flag matrices, see the [CLI Reference Guide](docs/cli.md).

---

## Contributing

Want to help build Zen Reports? See [CONTRIBUTING.md](CONTRIBUTING.md) for monorepo setup, build order, and development workflows.
