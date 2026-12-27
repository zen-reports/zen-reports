# @zen-reports/zen-runtime

The runner-agnostic Node runtime for Zen Reports. It owns the shared logic — config resolution, run-history persistence and querying, attachment processing, HTML report updating, and report launching — so the CLI, both reporter adapters, and the UI dev server share one implementation.

Types stay in [`@zen-reports/zen-core`](../core/README.md); this package adds no new domain types.

## Overview

`@zen-reports/zen-runtime` is the engine layer beneath [`@zen-reports/zen-cli`](../cli/README.md) and the reporter packages. It contains no interactive UI code and uses Node's built-in `node:sqlite` for local run-history persistence and analytics; `@clack/prompts` and `picocolors` are exclusive to the CLI, which also owns terminal analytics and MCP SQL querying via Node's built-in `node:sqlite`.

### Key Features

- **Config Resolution**: Discovers and validates `zen.config.ts`/`zen.config.js`, merges inline reporter options, and resolves run numbers, executor identity, and output directories.
- **History Engine**: SQLite run-history storage (`SqliteHistoryStore`) with schema migration, analytics queries, cleanup, and legacy JSONL import, plus remote sync via `RemoteHistoryStore`.
- **Attachments**: Normalizes runner-specific attachments (Playwright `test.attach`, Vitest `recordArtifact`) into the shared report shape.
- **Report Launching**: Resolves the `zr show` command and opens generated HTML report bundles in a browser.
- **Environment Detection**: OS name, runner versions, execution environment, and report output directory.

## Installation

Installed automatically as a dependency of `@zen-reports/zen-cli` and the reporter packages. Install it directly only when you need the runtime without the CLI:

```bash
npm install @zen-reports/zen-runtime
```

## Usage

```ts
import { SqliteHistoryStore, loadZenConfig, writeRunHistory } from '@zen-reports/zen-runtime';
```

The public surface is curated: the SQLite decomposition modules under `history/sqlite/` and the raw schema SQL constants stay private to the package.

## Documentation

- [Package reference](../../docs/packages/runtime.md)
- [Architecture](../../docs/architecture.md)
- [Contributing](../../CONTRIBUTING.md)

## Development

Run the package build to generate the runtime artifacts:

```bash
npm run build -w @zen-reports/zen-runtime
npm run test:runtime
```
