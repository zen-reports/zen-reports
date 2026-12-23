# Project Structure & Architecture

Zen Reports is a **multi-package monorepo** (npm workspaces). The root `package.json` (`zen-reports-monorepo`) owns the workspaces config, shared
lint/test/format scripts, and the per-package build/test orchestration. All runtime code lives under `packages/`.

```text
zen-reports/
├── package.json               # Monorepo root (npm workspaces: packages/*)
├── packages/
│   ├── core/                  # @zen-reports/zen-core                 → see [core](packages/core.md)
│   ├── runtime/               # @zen-reports/zen-runtime              → see [runtime](packages/runtime.md)
│   ├── cli/                   # @zen-reports/zen-cli                  → see [cli](packages/cli.md)
│   ├── ui/                    # @zen-reports/zen-ui                   → see [ui](packages/ui.md)
│   ├── reporter-playwright/   # @zen-reports/zen-reporter-playwright  → see [reporter](packages/reporter-playwright.md)
│   └── reporter-vitest/       # @zen-reports/zen-reporter-vitest      → see [reporter](packages/reporter-vitest.md)
└── zen-report/                # Generated self-contained report bundle output
```

---

## Package Dependency Graph

```mermaid
flowchart TD
    CORE["@zen-reports/zen-core<br/>types, schemas & shared utilities"]
    RUNTIME["@zen-reports/zen-runtime<br/>config resolution, history engine & report launching"]
    CLI["@zen-reports/zen-cli<br/>CLI (zr) interactive commands & viewer"]
    UI["@zen-reports/zen-ui<br/>React dashboard (report viewer)"]
    REP["@zen-reports/zen-reporter-playwright<br/>Playwright reporter adapter"]
    RVP["@zen-reports/zen-reporter-vitest<br/>Vitest reporter adapter"]
    SRV["@zen-reports/zen-server<br/>Hono ingestion API for team hosting"]

    RUNTIME -->|depends on| CORE
    CLI -->|depends on| RUNTIME
    UI -->|depends on| CORE
    UI -. devDependency (dev-server history API) .-> RUNTIME
    REP -->|depends on| CORE
    REP -->|depends on| RUNTIME
    RVP -->|depends on| CORE
    RVP -->|depends on| RUNTIME
    SRV -->|depends on| CORE
    REP -. devDependency (build-time template) .-> UI
    RVP -. devDependency (build-time template) .-> UI
    REP -. optional peer (report auto-open) .-> CLI
    RVP -. optional peer (report auto-open) .-> CLI
```

### About zen-server

[`zen-server`](https://github.com/zen-reports/zen-server) is maintained as a separate standalone repository at [GitHub](https://github.com/zen-reports/zen-server).

> **Important — License Distinction**:
> While `zen-reports` (including `@zen-reports/zen-core`, `@zen-reports/zen-runtime`, `@zen-reports/zen-cli`, `@zen-reports/zen-ui`, and `@zen-reports/zen-reporter-playwright`) is licensed under the permissive **MIT License**, `zen-server` is licensed under the restrictive **Functional Source License, Version 1.1, MIT Future License ([FSL-1.1-MIT](https://github.com/zen-reports/zen-server/blob/main/LICENSE))**.
> Under FSL-1.1-MIT, use of `zen-server` for competing commercial products or services is prohibited until the change date (2 years after publication), after which it converts to MIT. Internal use, non-commercial education, and non-commercial research are permitted.

### Package Overview

| Package                                | Role                                                                                                                                          | Depends on                                                          | Built with     |
| :------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ | :------------- |
| `@zen-reports/zen-core`                | Shared domain types, report/history schemas, and pure utility functions (CSV export, formatting, stats, theming, highlighting)                | —                                                                   | `tsc` + `vite` |
| `@zen-reports/zen-runtime`             | Runner-agnostic Node runtime: config resolution, run-history persistence & querying (SQLite/remote), report launching, and system diagnostics | `zen-core`                                                          | `vite` + `tsc` |
| `@zen-reports/zen-cli`                 | Interactive CLI commands (`zr`, `zen-reporter`), terminal menu dispatch, DuckDB history querying, and report serving                          | `zen-core`, `zen-runtime`                                           | `vite` + `tsc` |
| `@zen-reports/zen-ui`                  | Interactive HTML report dashboard; single-file Vite/React bundle with all UI tabs                                                             | `zen-core`; `zen-runtime` (devDependency, dev-server API)           | `vite`         |
| `@zen-reports/zen-reporter-playwright` | Playwright reporter lifecycle, report bundle generation, and test execution data processing                                                   | `zen-core`, `zen-runtime` (runtime); `zen-ui` (build-time template) | `vite` + `tsc` |
| `@zen-reports/zen-reporter-vitest`     | Vitest reporter lifecycle, report bundle generation, and test execution data processing (full parity with the shared config engine)           | `zen-core`, `zen-runtime` (runtime); `zen-ui` (build-time template) | `vite` + `tsc` |

> **Note:** Both reporter packages consume the built UI bundle as a build-time asset:
> `zen-ui` is declared as a devDependency, and `build:template`
> (`scripts/copy-template.mjs`) copies `index.html` + `favicon-*.svg` from the
> resolved `zen-ui` package into the reporter's `dist/`.
> Both reporter packages also declare `@zen-reports/zen-cli` as an _optional_ peer dependency:
> report auto-open (`zr show`) resolves the CLI binary through it and degrades gracefully when
> the CLI is not installed.
> Build order: `core → runtime → cli → ui → reporter:playwright → reporter:vitest`
> (root script: `npm run build`).

---

## High-Level Data Flow

```mermaid
flowchart TD
    PW["Playwright Test Execution"] -->|lifecycle hooks| REP["zen-reporter-playwright<br/>(reporter.ts, history stores)"]
    VT["Vitest Test Execution"] -->|reporter hooks| RVP["zen-reporter-vitest<br/>(reporter.ts, shared config engine)"]
    REP -->|report.json + history + attachments| BUNDLE["Self-contained report bundle<br/>(index.html)"]
    RVP -->|report.json + history + attachments| BUNDLE
    BUNDLE -->|embedded datasets| UI["zen-ui dashboard<br/>(Overview, Projects, Suites, Files, Failures, History, Insights, Trends)"]
    REP -->|remote mode| SRV["zen-server (Hono API)<br/>[Separate Repo / FSL-1.1-MIT]"]
    SRV --> PG[("PostgreSQL")]
    SRV --> OBJ[("S3 / GCS / Azure object storage")]
    UI -->|lazy-load remote details| SRV
```

- **Local mode:** the reporter writes `report.json`, SQLite `history.db`, and
  attachment files next to the generated `index.html`. The UI renders from
  datasets inlined into that single HTML file. See [reporter](packages/reporter-playwright.md).
- **Remote mode:** `RemoteHistoryStore` (in the reporter) uploads attachments
  directly to cloud storage via presigned URLs and streams run metadata to the
  server. The UI lazily fetches heavy test details from the server. See
  [`zen-server`](https://github.com/zen-reports/zen-server) and [reporter](packages/reporter-playwright.md).

---

## Detailed Package Documentation

- [`packages/core.md`](packages/core.md) — shared types, schemas & utilities
- [`packages/runtime.md`](packages/runtime.md) — config resolution, history engine & report launching
- [`packages/cli.md`](packages/cli.md) — CLI terminal interface & report viewer
- [`packages/ui.md`](packages/ui.md) — dashboard architecture, tabs & components
- [`packages/reporter-playwright.md`](packages/reporter-playwright.md) — reporter lifecycle, bundle generation & data flow
- [`packages/reporter-vitest.md`](packages/reporter-vitest.md) — Vitest reporter lifecycle, config parity & artifacts
- [`zen-server`](https://github.com/zen-reports/zen-server) — backend API, storage & REST reference (standalone repository)

## Dashboard Component Guides

User-facing guides for each dashboard tab, modal, and interactive widget live in [`components/`](components/), starting with [Overview](components/Overview.md), [Header](components/Header.md), [Sidebar](components/Sidebar.md), [Run Switcher](components/RunSwitcher.md), [Project Filter Dropdown](components/ProjectFilterDropdown.md), and [Config Generator](components/ConfigGenerator.md).
