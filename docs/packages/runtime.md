# `@zen-reports/zen-runtime` — Runner-Agnostic Node Runtime

> Package: `packages/runtime` · Deps: `@zen-reports/zen-core`, `jiti` · Consumed by: `zen-cli`, `zen-reporter-playwright`, `zen-reporter-vitest`, `zen-ui` (dev-server API)

The shared Node-side runtime for Zen Reports. It holds all runner-agnostic **logic** — config
resolution, run-history persistence and querying, attachment processing, HTML report updating, and
report launching — so the CLI, both reporters, and the UI dev server can share one implementation
instead of each re-deriving it. Types stay in [`@zen-reports/zen-core`](core.md); this package adds
no new domain types.

It contains **no interactive UI code** and uses Node's built-in `node:sqlite` for local run-history
persistence and analytics. `@clack/prompts` and `picocolors` are exclusively concerns of
[`@zen-reports/zen-cli`](cli.md).

---

## Source Layout

```text
packages/runtime/
├── package.json
├── tsconfig.json
├── tsconfig.lib.json
├── vite.runtime.config.ts  # SSR library build (dual ESM + CJS)
├── vitest.config.ts
├── dist/                   # Build output (dual ESM + CJS emit + .d.ts)
├── tests/                  # Vitest unit tests
└── src/
    ├── index.ts            # Curated public entry point / re-exports
    ├── config/
    │   ├── types.ts          # ReporterConfig interface
    │   ├── resolveConfig.ts  # Orchestrator: discovery, validation, merging & warnings
    │   ├── loadZenConfig.ts  # zen.config.ts/.js discovery & plain-object validation
    │   ├── configKeys.ts     # Known-key list, runner internals, closest-key suggestions
    │   ├── projectName.ts    # Project name derivation & package.json fallback
    │   ├── executor.ts       # Git executor identity (execFileSync)
    │   ├── runNumber.ts      # Run number resolution
    │   ├── outputDir.ts      # Output directory resolution & realpath handling
    │   ├── historyOptions.ts # History store options & projectId advisory
    │   └── legacyRuns.ts     # Legacy JSONL run counting
    ├── history/
    │   ├── HistoryStore.ts       # Storage adapter interface
    │   ├── RemoteHistoryStore.ts # Zen Server ingestion/query client
    │   ├── attachmentNotices.ts  # Run-level aggregation of attachment upload notices
    │   ├── migration.ts          # JSONL → SQLite migration entry point
    │   ├── schema.ts             # Table, index & view SQL
    │   ├── upload.ts             # Local run upload to a remote server
    │   └── sqlite/
    │       ├── SqliteHistoryStore.ts # Thin facade: connection + lifecycle orchestration
    │       ├── types.ts              # Store option & result types
    │       ├── coerce.ts             # Value coercion & corrupted-line warnings
    │       ├── connection.ts         # node:sqlite open + pragmas
    │       ├── schemaMigrations.ts   # Base tables, ALTER ladder, indexes & view
    │       ├── write.ts              # Run/test-case/attachment inserts
    │       ├── queries.ts            # Run listing & project summaries
    │       ├── analytics.ts          # Aggregated history data (flaky, slow, regressions…)
    │       ├── runReport.ts          # ReportData reconstruction for one run
    │       ├── cleanup.ts            # cleanHistory, pruneRuns & VACUUM
    │       └── jsonlMigration.ts     # Legacy JSONL run import
    ├── attachmentManager.ts  # Runner attachment normalization
    ├── gitUtils.ts           # Branch & commit detection
    ├── htmlUtils.ts          # Summary pruning & in-place HTML report updates
    ├── packageManager.ts     # Package manager detection
    ├── reportLauncher.ts     # `zr show` command resolution & auto-open
    ├── runHistory.ts         # Run ID/project ID derivation & row flattening
    ├── runHistoryWriter.ts   # Pending-run buffering & history write orchestration
    └── system.ts             # OS, runner version & report output dir detection
```

---

## Key Responsibilities

| Module                          | Purpose                                                                                                                                                                                                                                                                                                                             |
| :------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config/*`                      | Discovers and validates `zen.config.ts`/`zen.config.js`, merges inline options, resolves run numbers, executor identity, and output dir, and emits config warnings (orchestrated by `resolveConfig.ts` across focused modules)                                                                                                      |
| `history/HistoryStore.ts`       | Storage adapter interface shared by SQLite and remote stores; `getHistoryData(options?: HistoryQueryOptions)` accepts `{ windowSize, filters, limits, sections }` (`limits` applies to SQLite only; `sections` is also forwarded to remote `/api/v1/history?sections=...` with `project_trends` mapped to `runs`)                   |
| `history/sqlite/*`              | SQLite history engine: schema creation & migration, run/test-case/attachment writes, analytics queries, cleanup, and JSONL migration (with `history_meta` skip cache)                                                                                                                                                               |
| `history/attachmentNotices.ts`  | Aggregates structured per-attachment upload notices (`AttachmentNotice[]`) into at most two severity-prefixed run-level strings (`warning:` / `error:`)                                                                                                                                                                             |
| `history/RemoteHistoryStore.ts` | Zen Server history client with `projectId` fallback, bounded request timeouts, credential-redacted errors, structured attachment upload notices (`getLastSavedAttachmentNotices()`), and a two-class contract: `RemoteHistoryError` (HTTP status) vs `RemoteNetworkError` (timeout / unreachable / invalid JSON / invalid response) |
| `history/upload.ts`             | Uploads locally persisted runs to a remote Zen server, forwarding raw (non-derived) `system_notices` via `getRawSystemNotices` to avoid double-aggregating attachment notices                                                                                                                                                       |
| `runHistoryWriter.ts`           | Buffers pending runs and dispatches them to the SQLite or remote store                                                                                                                                                                                                                                                              |
| `attachmentManager.ts`          | Normalizes runner-specific attachments (Playwright `test.attach`, Vitest `recordArtifact`) into the shared `RawAttachment` shape                                                                                                                                                                                                    |
| `htmlUtils.ts`                  | Prunes report data for summary pages and updates existing HTML report bundles in place                                                                                                                                                                                                                                              |
| `reportLauncher.ts`             | Resolves the `zr show` command and opens the generated report in a browser                                                                                                                                                                                                                                                          |
| `system.ts`                     | Detects OS name, runner versions, execution environment, and the report output directory                                                                                                                                                                                                                                            |

---

## Build & Usage

```bash
npm run build -w @zen-reports/zen-runtime   # vite (dual ESM + CJS) + tsc (.d.ts)
npm run test:runtime                        # Vitest unit tests
```

All consumers import it as `@zen-reports/zen-runtime` (workspace-resolved). The barrel is curated:
SQLite internals (`history/sqlite/*` decomposition modules) and raw schema SQL stay private to the
package.

The remote-history error classes (`RemoteHistoryError`, `RemoteNetworkError`, and
`RemoteNetworkErrorKind`) are part of the public barrel so consumers can branch on HTTP status
versus network-failure kind.

---

## Relationship to the CLI

`@zen-reports/zen-cli` is a **thin interactive layer** built on top of this runtime. It owns the
`zr`/`zen-reporter` binaries, the `@clack/prompts` menu and dispatch, SQLite history
queries, and the static HTTP report viewer — and re-exports only the runtime symbols its `bin/`
commands consume.

```mermaid
flowchart LR
    REP["zen-reporter-playwright<br/>& zen-reporter-vitest"] -->|records runs| RUNTIME["@zen-reports/zen-runtime"]
    CLI["@zen-reports/zen-cli<br/>(zr menu + SQLite viewer)"] -->|depends on| RUNTIME
    RUNTIME -->|reads / updates| DB[("history.db<br/>(SQLite)")]
    RUNTIME -->|syncs| SRV["zen-server"]
```
