# Config Generator

An interactive modal that generates a ready-to-paste Zen Reports configuration snippet, matched to the runner that produced the active report: a `playwright.config` snippet for Playwright reports and a `vitest.config` snippet for Vitest reports. Open it from the sidebar's **Config Generator** entry or by pressing <kbd>c</kbd> anywhere.

---

## Overview

- Title: **Playwright Config Generator** or **Vitest Config Generator** depending on the active report's runner, with the subtitle "Customize Zen Reports options and copy the configuration directly into your `playwright.config.ts`" (or `vitest.config.ts`, or `.js` when JavaScript is selected). When settings differ from the baseline, the subtitle reports how many settings were modified.
- A status chip shows the baseline source — **Config file** (loaded from the project's Zen config file when no report exists), **Run configuration** (loaded from the active run), or **Default configuration** — or **Modified configuration** with a **Reset all** button that restores the original values.
- A live syntax-highlighted code preview shows the generated configuration as you change options, highlighting modified lines.
- All option dropdowns use the shared themed `DropdownSelect` control with keyboard navigation (arrow keys, <kbd>Home</kbd>, <kbd>End</kbd>). Pressing <kbd>Esc</kbd> closes any open dropdown before blurring inputs or closing the modal. The **History Recording Mode** dropdown uses automatic vertical placement (`placement="auto"`), opening above when the modal height would clip it below (local/disabled modes) and below when sufficient room exists (remote mode).

---

## Settings

### General Settings

A 2×2 grid of core fields:

| Option           | Purpose                                                          |
| :--------------- | :--------------------------------------------------------------- |
| Output Directory | Where reports are written (default `zen-report`).                |
| Project Name     | Project name used in the generated config.                       |
| Test Run Name    | Name given to the run in the report (e.g. `Nightly Build #{N}`). |
| Test Environment | Optional environment label for the run (e.g. `staging`, `prod`). |

### Theme & Presentation

| Option                    | Options                                                                                                                                                                               |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Theme                     | Bamboo (Green / Classic), Lotus (Indigo / Lime), Oasis (Electric Blue / Navy).                                                                                                        |
| Dark Mode State           | Follow OS (system), Dark Mode Always, Light Mode Always.                                                                                                                              |
| Standalone `summary.html` | Toggle to also emit an independent, self-contained `summary.html` — initialized from the active run's configuration (default off / `false`) — see [Summary](./Summary.md).            |
| Minimal Report            | Toggle that disables run history tracking and produces a lightweight report that hides the heavy analytical and historical trend views (`Projects`, `History`, `Insights`, `Trends`). |

### Execution

| Option           | Options                                                                        |
| :--------------- | :----------------------------------------------------------------------------- |
| Console Progress | Auto (detect TTY), Single Line Ticker, Multi-Line Dot Mode, Disabled (Silent). |
| Auto-Open Report | Never, On Failure Only, or Always.                                             |

### History

| Option                    | Details                                                                                                                                                                                                                                                                                                                               |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| History Recording Mode    | **Local SQLite (default)** (`auto`), **Local SQLite (customizable)** (`enabled`), **Disabled (Single-run only)** (`disabled`), or **Remote Zen Server / Team Hosting** (`remote`). Existing explicit local `history` config objects map to **Local SQLite (customizable)** so custom settings stay visible and editable.              |
| Server URL & API Key      | Remote mode only. Read-only references to `process.env.ZEN_SERVER_URL` and `process.env.ZEN_SERVER_API_KEY`, emitted directly into the generated snippet with `TODO` comments so credentials are never hardcoded.                                                                                                                     |
| Project ID (remote)       | Editable text input (placeholder `frontend-e2e`; hyphenate words, avoid spaces). Leave blank to fall back to `process.env.ZEN_PROJECT_ID`. Must match the API key's project scope — the server rejects ingestion with `403` when they differ.                                                                                         |
| Run ID (remote, optional) | Editable text input (placeholder `e.g. process.env.GITHUB_RUN_ID`). When omitted, Zen Reports falls back to `ZEN_REPORTER_RUN_ID`, `GITHUB_RUN_ID`, or a deterministic ID derived from the run's start time, name, and shard.                                                                                                         |
| Connection & Uploads      | Collapsible accordion (remote mode): **Request Timeout (ms)** (default `10000`), **Attachment Upload Timeout (ms)** (default `300000`), **Max Attachment Size (MiB)** (default `200`), and **Fallback to local SQLite if remote unreachable** (default on). Numeric and fallback options are emitted only when changed from defaults. |
| Advanced History Settings | Collapsible accordion (customizable local mode): **Project ID (Optional)** (groups local history runs and prevents renaming the repository or package from splitting history), **Database File** (default `history.db`), **Report Runs** (default `50`), and **Retention Limit** (default `1000`).                                    |

Both local SQLite options record runs to the local SQLite database (`history.db`). A helper note explaining this appears directly below the **History Recording Mode** dropdown only in local modes and is hidden in disabled and remote modes. In remote mode, a callout explains that database (`DATABASE_URL`) and object storage (S3/GCS/Azure) are configured on your Zen Server instance rather than in Zen Reports.

---

## Output Format & Copy

- A segmented format selector renders the snippet as **TypeScript (.ts)** or **JavaScript (.js)**.
- The target filename switches with the report's runner: `vitest.config.ts` / `vitest.config.js` for Vitest reports and `playwright.config.ts` / `playwright.config.js` for Playwright reports. For Vitest reports the snippet imports `defineConfig` from `vitest/config` and registers the reporter as `new ZenVitestReporter({...})` alongside the `'default'` reporter.
- The **Copy** button copies the full clean generated configuration to the clipboard and flips to **Copied!** for a moment.

---

## Related

- What each generated option does at runtime: see the [Configuration guide](../configuration.md).
- Opening the modal: <kbd>c</kbd> (see [Keyboard Shortcuts Guide](../keyboard-shortcuts.md)).
