# `@zen-reports/zen-core` — Shared Types & Utilities

> Package: `packages/core` · Deps: none · Consumed by: `zen-runtime`, `zen-ui`, `zen-cli`, `zen-reporter-playwright`, `zen-reporter-vitest` (and standalone `zen-server`)

The foundation package of the monorepo. It contains **no runtime framework
code** — only shared domain types, schemas, and pure utility functions that
are reused across the UI, CLI, reporter, and standalone server. Published as an ESM/CJS dual
package (`dist/index.js` / `dist/index.cjs` with `dist/index.d.ts` types).

---

## Source Layout

```text
packages/core/
├── package.json
├── tsconfig.json
├── dist/                    # Build output (dual ESM + CJS emit)
└── src/
    ├── index.ts             # Public entry point / re-exports
    ├── types/
    │   ├── report.ts        # Core Playwright execution report models (TestCase, ResultSummary, etc.)
    │   ├── history.ts       # Historical analytics, query options & run row schemas
    │   └── notifications.ts # Structured notification schemas (AppNotification, preferences, extractor)
    ├── historyDefaults.ts  # Shared remote timeout and attachment upload size defaults
    ├── codeHighlighting.ts  # Syntax highlighting for step code snippets & error stack traces
    ├── cryptoUtils.ts       # Pure JavaScript SHA-256 hashing (no native crypto dependency)
    ├── exportFilename.ts    # Sanitized export filename builder
    ├── pathUtils.ts         # Path containment checks (handles filesystem roots)
    ├── exportToCsv.ts       # Zero-dependency RFC 4180 CSV exporter with UTF-8 BOM
    ├── errorSignature.ts    # Error text normalization & deterministic error signatures
    ├── formatters.ts        # Duration, timestamp, text & cross-platform file path formatting + terminal summary table
    ├── progressPrinter.ts   # Shared terminal progress ticker (`line`/`dot`/`none` modes) for the Playwright & Vitest reporters
    ├── statsUtils.ts        # Single-pass O(N) project stats calculator & executive KPI generator
    ├── stepCategoryClassifier.ts # Title-based step category classification & counters
    ├── tagColors.ts         # Deterministic HSL color generator for tags
    ├── theme.ts             # Unified UI theme tokens, project identity color palette & status color palettes
    ├── terminalMessages.ts  # Severity-prefixed terminal lifecycle messages (`formatZenMessage`), TTY-aware coloring
    └── visualDiff.ts        # Actual/expected/diff image attachment pairing for visual regression
```

---

## Key Responsibilities

| `Module`                    | Purpose                                                                                                                                                                                                                                             |
| :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types/report.ts`           | Canonical report models shared by all packages (runner-agnostic for Playwright & Vitest): `TestCase`, `ResultSummary`, run metadata with the `runner` field, attachment records                                                                     |
| `types/history.ts`          | Historical run/test/file row schemas (including `HistoryFileRow.project`), query options (`HistoryQueryOptions`, `HistoryAnalyticsLimits`, `HistoryAnalyticsSection`), and remote config types shared by the SQLite store, remote store, and server |
| `historyDefaults.ts`        | Shared default constants for remote request timeout (`DEFAULT_REMOTE_TIMEOUT_MS`), attachment upload timeout (`DEFAULT_ATTACHMENT_UPLOAD_TIMEOUT_MS`), and max attachment size (`DEFAULT_MAX_ATTACHMENT_SIZE_BYTES`)                                |
| `types/notifications.ts`    | Notification models (`AppNotification`, category, scope, preferences) & report extractor (`extractNotificationsFromReport`)                                                                                                                         |
| `statsUtils.ts`             | Single-pass O(N) project statistics, latency percentiles (`p50`, `p75`, `p95`), and executive KPI computation (used by UI and summary generation)                                                                                                   |
| `theme.ts`                  | Theme tokens (Bamboo, Lotus, Oasis), project identity color palette & status color palettes consumed by the UI                                                                                                                                      |
| `exportToCsv.ts`            | RFC 4180 CSV export with UTF-8 BOM (used by UI exports and `zr summary`)                                                                                                                                                                            |
| `codeHighlighting.ts`       | Syntax highlighting for step snippets and error stack traces rendered in the UI                                                                                                                                                                     |
| `cryptoUtils.ts`            | Pure JavaScript SHA-256 hashing (no native crypto dependency) used for error signature computation                                                                                                                                                  |
| `errorSignature.ts`         | Error text normalization and deterministic SHA-256 error signatures for flaky/regression clustering                                                                                                                                                 |
| `formatters.ts`             | Duration, timestamp, file path formatting shared across UI and CLI, plus the ASCII terminal summary table                                                                                                                                           |
| `progressPrinter.ts`        | Shared terminal progress ticker (`line`/`dot`/`none` modes) used by both reporters                                                                                                                                                                  |
| `terminalMessages.ts`       | Severity-prefixed terminal lifecycle messages (`formatZenMessage`) with TTY-aware coloring, used by both reporters and the CLI history writer                                                                                                       |
| `visualDiff.ts`             | Pairs actual/expected/diff image attachments for visual regression display in test case detail                                                                                                                                                      |
| `stepCategoryClassifier.ts` | Classifies step titles into categories for the Trends tab                                                                                                                                                                                           |
| `tagColors.ts`              | Deterministic tag colors for tag clouds and filters                                                                                                                                                                                                 |
| `exportFilename.ts`         | Builds safe, sanitized export filenames                                                                                                                                                                                                             |
| `pathUtils.ts`              | Path containment utilities (`isPathContained`) handling filesystem roots safely                                                                                                                                                                     |

---

## Build & Usage

```bash
npm run build -w @zen-reports/zen-core   # tsc (ESM + .d.ts) + vite (CJS bundle)
```

All other packages import it as `@zen-reports/zen-core` (workspace-resolved).
Because it is the single source of truth for report and history schemas, any
schema change starts here and ripples to `zen-runtime`, `zen-ui`, `zen-cli`, `zen-reporter-playwright`,
`zen-reporter-vitest`, and the standalone `zen-server` repository.
