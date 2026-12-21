# `@zen-reports/zen-cli` — Terminal Interface & Report Viewer

`@zen-reports/zen-cli` provides the standalone terminal dashboard, command-line interface (`zr` and `zen-reporter`), DuckDB/SQLite local history querying engine, and static HTTP viewer for Zen Reports.

It is a **thin interactive layer**: the runner-agnostic logic (config resolution, history persistence, report launching) lives in [`@zen-reports/zen-runtime`](runtime.md), and this package re-exports only the runtime symbols its `bin/` commands consume. `@clack/prompts` and `picocolors` are exclusive to this package; `@duckdb/node-api` is an optional peer dependency also used by the reporter adapters' history engine.

---

## Role in the Architecture

```mermaid
flowchart LR
    Reporter["zen-reporter-playwright<br/>& zen-reporter-vitest"] -->|records runs| RUNTIME["@zen-reports/zen-runtime<br/>(History Engine)"]
    CLI["@zen-reports/zen-cli<br/>(zr menu + DuckDB viewer)"] -->|depends on| RUNTIME
    RUNTIME -->|reads / updates| DB[("history.db<br/>(SQLite)")]
    CLI -->|queries via DuckDB| DB
    CLI -->|serves| Report["zen-report/<br/>(HTML Report)"]
```

`@zen-reports/zen-cli` acts as the interactive management and serving layer:

- **CLI Binaries**: Provides `zr` and `zen-reporter` globally or locally via `npx`.
- **Interactive Menu**: Renders the `@clack/prompts`-driven command menu and dispatch.
- **History Queries**: Runs DuckDB embedded queries over the SQLite history database written by `zen-runtime`.
- **Report Serving**: Serves the generated static HTML report via `zr show`.
- **Diagnostics & Data**: Provides `zr env`, `zr summary`, `zr history query`, and CSV exports.

---

## Installation

Install explicitly for standalone report viewing and CLI usage (`@zen-reports/zen-reporter-playwright` and `@zen-reports/zen-reporter-vitest` depend on `@zen-reports/zen-runtime` and list `@zen-reports/zen-cli` only as an optional peer dependency for `zr show` auto-open):

```bash
npm install @zen-reports/zen-cli
```

---

## Commands

See [CLI Documentation](../cli.md) for full usage and command syntax.

```bash
# Serve generated report
npx zr show

# Inspect historical trends and runs
npx zr history
npx zr history flaky
npx zr history slow
npx zr history trends
npx zr history trends duration

# Output Markdown summary snippet
npx zr summary
```
