# @zen-reports/zen-reporter-vitest

The official Vitest reporter for Zen Reports. It provides seamless integration for Vitest suites, enabling interactive report generation, history persistence, and CLI interaction.

## Overview

This package bridges Vitest's test lifecycle with the Zen Reports ecosystem. It provides:

- **Interactive Report**: Self-contained `index.html` dashboard with run metrics, suite & spec file explorer, deep-dive failure analysis with error-signature clustering, visual regression diff viewer, historical trends, and a Notification Center.
- **Live Progress**: Console execution ticker during test runs (`line`, `dot`, or `none`).
- **History Persistence**: Automatic local SQLite storage, or remote sync with the Zen Server, powering flaky, regression, and slow-test intelligence.
- **Attachments**: Captures Vitest artifact attachments (screenshots, error-context documents, logs) into the report and history.
- **Standalone Summary**: Optional `summary.html`/`summary.json` for executive reviews and CI artifacts.
- **Theming**: Bamboo, Lotus, and Oasis themes with light, dark, or system-driven mode.

## Installation

```bash
npm install -D @zen-reports/zen-reporter-vitest
```

## Usage

Install the published `@zen-reports/zen-reporter-vitest` package and register a `ZenVitestReporter` instance in the `test.reporters` array of your `vitest.config.ts`. It works with zero configuration:

```ts
import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from '@zen-reports/zen-reporter-vitest';

export default defineConfig({
  test: {
    reporters: [
      'default', // optional — keep the built-in reporter alongside the Zen reporter
      new ZenVitestReporter(),
    ],
  },
});
```

To customize behavior, pass any of the options from the table below to the constructor:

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
        theme: 'Oasis',
        singleSummaryFile: true,
      }),
    ],
  },
});
```

Inline options win field-by-field over an optional `zen.config.ts`/`.js` discovered next to your `vitest.config.ts` (probed upwards towards the working directory).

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

## Artifacts & Attachments

The reporter works with Vitest `>= 3.0.0`. Test attachments rely on Vitest's artifact API, which requires **Vitest 4.0.11+**; on older versions, attachments are omitted and the rest of the report is unaffected. Tests can record files:

```ts
import { recordArtifact } from 'vitest';

it('captures failure', async (context) => {
  await recordArtifact(context.task, {
    type: 'my-suite:screenshot',
    attachments: [{ contentType: 'image/png', path: 'failure.png' }],
  });
});
```

Artifacts are copied into the `<outputDir>/attachments/` folder and embedded in the final HTML report.

## Viewing the Report

```bash
npx zen-reporter show
```

## Documentation

- [Package reference & internals](../docs/packages/reporter-vitest.md)
- [Configuration guide](../docs/configuration.md)
