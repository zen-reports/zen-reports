# @zen-reports/zen-reporter-playwright

The official Playwright reporter adapter for Zen Reports. It integrates into Playwright as a custom reporter, processes test execution data, persists run history via `@zen-reports/zen-runtime`, and generates self-contained HTML report bundles.

## Installation

```bash
npm install -D @zen-reports/zen-reporter-playwright
```

## Overview

This package bridges Playwright's test lifecycle with the Zen Reports ecosystem. It provides:

- **Interactive Report**: Self-contained `index.html` dashboard with run metrics, suite & spec file explorer, deep-dive failure analysis with error-signature clustering, visual regression diff viewer, historical trends, and a Notification Center.
- **Live Progress**: Console execution ticker during test runs (`line`, `dot`, or `none`).
- **History Persistence**: Automatic local SQLite storage, or remote sync with the Zen Server, powering flaky, regression, and slow-test intelligence.
- **Attachments**: Captures Playwright attachments (screenshots, videos, trace files, logs) into the report and history.
- **Standalone Summary**: Optional `summary.html`/`summary.json` for executive reviews and CI artifacts.
- **Theming**: Bamboo, Lotus, and Oasis themes with light, dark, or system-driven mode.

## Usage

Add it to your `playwright.config.ts` or `playwright.config.js` using the zero-config setup:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: '@zen-reports/zen-reporter-playwright',
});
```

## Configuration Options

The reporter supports a wide range of configuration options. For a full reference including types and production recipes, see the [Zen Reports Configuration Guide](../docs/configuration.md).

| Option              | Type                                       | Default                       | Description                                                                                                                                                                        |
| :------------------ | :----------------------------------------- | :---------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outputDir`         | `string`                                   | `"zen-report"`                | Directory where the report bundle, media attachments, and SQLite database are saved.                                                                                               |
| `projectName`       | `string`                                   | _derived from `package.json`_ | Project title displayed in the dashboard navigation header.                                                                                                                        |
| `testRunName`       | `string`                                   | `"Test Run #{N}"`             | Dynamic run title displayed in the top bar. `{N}` is replaced with the monotonic run sequence number.                                                                              |
| `theme`             | `'Bamboo' \| 'Lotus' \| 'Oasis'`           | `"Bamboo"`                    | Initial color theme applied to the web dashboard.                                                                                                                                  |
| `darkMode`          | `'system' \| 'light' \| 'dark' \| boolean` | `'system'`                    | Initial dark/light mode: `'system'` follows the OS preference, `'dark'`/`true` forces dark, `'light'`/`false` forces light.                                                        |
| `singleSummaryFile` | `boolean`                                  | `false`                       | When `true`, generates a standalone `summary.html` for executive summaries and CI artifacts.                                                                                       |
| `minimalReport`     | `boolean`                                  | `false`                       | When `true`, disables history tracking and suppresses analytical charts for an ultra-lean report.                                                                                  |
| `enableHistory`     | `'auto' \| boolean`                        | `"auto"`                      | Simple history switch. `"auto"` (default) and `true` both record runs to the local SQLite database (`history.db`) via the built-in `node:sqlite` engine; `false` disables history. |
| `history`           | `HistoryConfig`                            | _unset_                       | Advanced history configuration: `true`, `false`, `{ mode: 'local', ... }`, `{ mode: 'remote', ... }`, or `{ mode: 'off' }`.                                                        |
| `consoleProgress`   | `'auto' \| 'line' \| 'dot' \| boolean`     | `"auto"`                      | Terminal execution ticker style. `"auto"` chooses `line` in interactive TTY and `dot` in non-interactive CI.                                                                       |
| `openAutomatically` | `'always' \| 'never' \| 'on-failure-only'` | `"never"`                     | Controls whether to automatically open the report in a web browser upon test completion.                                                                                           |
| `systemNotices`     | `string[]`                                 | _unset_                       | Custom environment notices or operational alerts displayed in the report's Notification Center.                                                                                    |
| `errorLog`          | `boolean`                                  | `true`                        | Writes `<outputDir>/zen-reports-errors.jsonl` when warnings or errors occur (overwritten per run; overridable via `ZEN_REPORTS_ERROR_LOG`).                                        |

## CLI Integration

Once the report is generated, you can view it immediately using the `zr` command:

```bash
npx zr show
```

## Documentation

- [Package reference & internals](../docs/packages/reporter-playwright.md)
- [Configuration guide](../docs/configuration.md)
- [Contributing](../CONTRIBUTING.md)
