# @zen-reports/zen-core

The foundation package of the Zen Reports monorepo. It provides the single source of truth for shared domain types, schemas, and pure utility functions used across all Zen Reports packages.

## Overview

`@zen-reports/zen-core` contains **no runtime framework code**. It is designed as a lightweight, high-performance library that provides the data models and logic common to:

- `@zen-reports/zen-runtime` (config resolution and history engine)
- `@zen-reports/zen-cli` (CLI dashboard and viewer)
- `@zen-reports/zen-ui` (React report dashboard)
- `@zen-reports/zen-reporter-playwright` (Playwright reporter adapter)
- `@zen-reports/zen-reporter-vitest` (Vitest reporter adapter)
- Standalone `zen-server` (remote ingestion API for team hosting)

## What It Provides

- **Shared domain types**: canonical test execution report models (test cases, results, suites, attachments), historical run/test row schemas for local and remote storage, and notification models with a report extractor.
- **Statistics & KPIs**: single-pass O(N) project statistics, latency percentiles (`p50`, `p75`, `p95`), and executive KPI computation.
- **Terminal utilities**: duration, timestamp, and file path formatting, ASCII terminal summary tables, and TTY progress ticker rendering.
- **Presentation helpers**: unified UI theme tokens and status color palettes, deterministic tag colors, syntax highlighting for code snippets and stack traces, image pairing for visual regression display, and title-based step category classification.
- **Data export**: RFC 4180 CSV export with UTF-8 BOM and sanitized export filename generation.
- **Signatures & hashing**: pure JavaScript SHA-256 hashing (no native crypto dependency) and deterministic error signatures for error clustering.

For the module-by-module source layout and internal details, see [`docs/packages/core.md`](../docs/packages/core.md).

## Development & Usage

### Installation

In a monorepo context, this package is resolved via npm workspaces. For external projects, install via:

```bash
npm install @zen-reports/zen-core
```

### Building

When developing locally, run the build script to generate dual ESM/CJS outputs and type definitions:

```bash
npm run build -w @zen-reports/zen-core
```

### Design Philosophy

Any change to report or history schemas **must start here**. Because all other packages consume these types, changes to `zen-core` ripple through the entire ecosystem, ensuring consistent data handling across CLI, UI, and both reporters.
