# `@zen-reports/zen-reporter-playwright` — Playwright Reporter Adapter

> Package: `packages/reporter-playwright` · Runtime deps: `@zen-reports/zen-core`, `@zen-reports/zen-runtime` · Dev dep: `@zen-reports/zen-ui` (build-time template only) · Entry: `dist/reporter.cjs`

The official Playwright reporter adapter for Zen Reports. It plugs into Playwright as a custom reporter,
processes test execution data, persists run history via `@zen-reports/zen-runtime`, and generates the
self-contained HTML report bundle.

---

## Source Layout

```text
packages/reporter-playwright/
├── src/
│   └── lib/
│       ├── reporter.ts          # Playwright reporter lifecycle orchestrator (onBegin, onTestEnd, onEnd)
│       ├── progressPrinter.ts   # Re-export adapter for the shared ProgressPrinter from `zen-core` ('line' | 'dot' | 'none')
│       ├── attachmentManager.ts # Thin Playwright adapter over the shared zen-runtime attachment manager (normalizes string bodies to utf-8)
│       └── htmlReportGenerator.ts # Loads the UI template, injects JSON datasets, emits report
├── vite.reporter.config.ts    # Vite build for the reporter bundle
└── tsconfig.lib.json
```

---

## Reporter Data Flow (Local Mode)

```mermaid
flowchart TD
    A["Playwright Test Execution"] -->|onBegin / onTestEnd / onEnd| B["ZenReporter (src/lib/reporter.ts)"]
    B -->|TTY progress| B1["ProgressPrinter ➔ console (line / dot / none)"]
    B -->|git metadata| B2["gitUtils (commit & branch)"]
    B -->|attachments| B3["attachmentManager (adapter) ➔ shared attachmentManager (zen-runtime) ➔ <outputDir>/attachments/"]
    B -->|history persistence| B4["SqliteHistoryStore ➔ <outputDir>/history.db"]
    B -->|run result| C["<outputDir>/report.json"]
    C & B4 -->|injects datasets| G["htmlReportGenerator (UI template from zen-ui)"]
    G --> H["<outputDir>/index.html (self-contained dashboard)"]
```

```text
Playwright Test Execution
  hooks: onBegin ➔ onTestBegin ➔ onTestEnd ➔ onEnd
    ├── TTY Progress  ➜ ProgressPrinter
    ├── Attachments   ➜ attachmentManager ➜ shared manager (zen-runtime)
    ├── Git Metadata  ➜ gitUtils
    └── History       ➜ HistoryStore (SQLite local / RemoteHistoryStore Zen Server)
            │
            ▼
  <outputDir>/report.json (+ history.db, attachments/)
            │
            ▼
  htmlReportGenerator
  inlines report.json & history.json into <script id="report-data">
            │
            ▼
  <outputDir>/index.html  ➜  `zr show` serves it on 127.0.0.1
```

### Remote (Zen Server / Team Hosting) Mode

`RemoteHistoryStore` replaces the local SQLite store: it requests presigned
upload URLs from `@zen-reports/zen-server` (an optional service maintained in a
separate repository under the restrictive FSL-1.1-MIT license), PUTs attachment
binaries directly to S3/GCS/Azure object storage, and streams lightweight run
metadata to the PostgreSQL-backed ingestion API. See the [zen-server documentation](https://github.com/zen-reports/zen-server#readme).

Remote mode requires an `apiKey` and an explicit `projectId` (or the `ZEN_SERVER_API_KEY` / `ZEN_PROJECT_ID` environment variables). The reporter validates these at startup and, when either is missing, writes the error to stderr and exits before any test runs instead of completing the run and failing ingestion at the end (see the fail-fast validation note in `docs/configuration.md`).

---

## Build Pipeline

```bash
npm run build -w @zen-reports/zen-reporter-playwright
```

1. **`build:template`** — copies the data-free UI bundle
   (`packages/ui/dist/index.html`) into the reporter's `dist/`.
2. **`build:reporter`** — Vite-bundles the reporter entry (`dist/reporter.js`/`.cjs`)
   and emits type declarations via `tsc -p tsconfig.lib.json`.

Build order from the monorepo root: `core → runtime → cli → ui → reporter:playwright` (`npm run build`).

---

## CLI (`zr`)

The `bin/zen-reporter.js` entry (published as `zr` / `zen-reporter`) launches an
interactive menu or a direct command: `zr show`, `zr history ...`,
`zr summary`, `zr env`, `zr help`. See [cli.md](../cli.md).
