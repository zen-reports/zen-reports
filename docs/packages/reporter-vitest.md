# `@zen-reports/zen-reporter-vitest`

Vitest reporter for Zen Reports.

## Installation

```bash
npm install -D @zen-reports/zen-reporter-vitest
```

## Usage

Add `ZenVitestReporter` to `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from '@zen-reports/zen-reporter-vitest';

export default defineConfig({
  test: {
    reporters: [
      'default',
      new ZenVitestReporter({
        outputDir: 'zen-report',
        projectName: 'my-vitest-suite',
      }),
    ],
  },
});
```

## Configuration

The reporter accepts the same option keys as the Playwright reporter (see `docs/configuration.md`): inline options win field-by-field over an optional `zen.config.json` discovered next to your `vitest.config.ts` (probing upwards towards the working directory). Run numbers for `testRunName` patterns containing `#{N}` are probed monotonically from existing history, the same as the Playwright reporter. `theme`, `darkMode`, `configWarnings`, and `systemNotices` are persisted into the report model, and `openAutomatically` opens the report via `zr show` when enabled.

## Generated Artifacts

A completed run writes the same artifacts as the Playwright reporter into the output directory:

- `index.html` — the interactive report with embedded run data.
- `report.json` — the full report data model (consumed by `zr summary` and the UI dev server).
- `summary.json` / `summary.html` — standalone summary files when `singleSummaryFile` is enabled.
- `history.db` / `history.json` — SQLite run history and its JSON snapshot when `enableHistory` is not `false`.
- `.zen-config.json` — cached output-directory and history metadata used by CLI remote-history resolution.

Terminal output matches the Playwright reporter: a live progress ticker (`consoleProgress`), failure/timeout/interrupt lines per test, and a final ASCII summary table with a `zr show` hint.

## Viewing the Report

```bash
npx zen-reporter show
```
