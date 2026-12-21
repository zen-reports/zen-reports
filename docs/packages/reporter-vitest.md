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

The reporter accepts the same option keys as the Playwright reporter (see `docs/configuration.md`) — full parity with the shared config engine: inline options win field-by-field over an optional `zen.config.ts`/`.js` discovered next to your `vitest.config.ts` (probing upwards towards the working directory). Run numbers for `testRunName` patterns containing `#{N}` are probed monotonically from existing history, the same as the Playwright reporter. `theme`, `darkMode`, `configWarnings`, and `systemNotices` are persisted into the report model, and `openAutomatically` opens the report via `zr show` when enabled. The generated report is tagged `runner: 'vitest'`, which drives the dashboard's runner-aware branding (sidebar subtitle and tab title). The run summary records the installed Vitest version (`vitestVersion`), OS name (`osName`), and git commit metadata, which are persisted to run history alongside the `runner` identifier for later reconstruction.

At initialization the reporter resolves and validates the configuration; when fatal errors are present — for example remote history missing a required `apiKey` or `projectId` — it prints them and throws, so the run aborts before any test executes (see the fail-fast validation note in `docs/configuration.md`).

## Test Tags & Annotations

- **Tags**: Vitest tags declared on a test (`it('name', { tag: 'smoke' })` or `test.skip('...', { tag: [...] })`) are ingested into the report model. Tagged tests render tag chips in the Suites tab and become filterable via the tag filters / tag cloud across the dashboard — the same tag pipeline as the Playwright reporter.
- **Annotations**: records made with `context.annotate` during a test (Vitest 4.x) are mapped into the report's annotation entries and rendered in the test case detail's Annotations & Description section.

```ts
it('records context', (context) => {
  context.annotate({ type: 'notice', message: 'Ran against the staging API' });
});
```

---

## Generated Artifacts

A completed run writes the same artifacts as the Playwright reporter into the output directory:

- `index.html` — the interactive report with embedded run data.
- `report.json` — the full report data model (consumed by `zr summary` and the UI dev server).
- `summary.json` / `summary.html` — standalone summary files when `singleSummaryFile` is enabled.
- `history.db` / `history.json` — SQLite run history and its JSON snapshot when `enableHistory` is not `false`.
- `attachments/` — test attachments (screenshots, error-context documents, logs) copied into the report directory when tests record artifacts.
- `.zen-config.json` — cached output-directory and history metadata used by CLI remote-history resolution.

Terminal output matches the Playwright reporter: a live progress ticker (`consoleProgress`), failure/timeout/interrupt lines per test, and a final ASCII summary table with a `zr show` hint.

## Test Artifacts & Attachments

Tests can attach files or inline data (e.g. screenshots, error-context documents) via Vitest's test-artifact API (`recordArtifact` and `context.attach`). The reporter reads recorded artifacts through the reporter hook's `artifacts()` getter, normalizes their attachments with the shared attachment manager from `@zen-reports/zen-runtime`, and attaches them to the failed (or passing) test case:

- **Local files** are copied into `<outputDir>/attachments/` under sanitized, test-scoped file names, so archived reports stay self-contained.

Vitest itself stages local attachment files in the project's `attachmentsDir` (default: `.vitest/attachments`) before the reporter copies them into the report. That staging directory is transient runtime state, so add `.vitest/` to your project's `.gitignore` to avoid committing it.

- **External `http(s)://` paths** are preserved as-is when no inline body is present (the UI fetches them when the report is served); when an inline body is also present, it is materialized locally so the report works offline.
- **Inline bodies** are embedded in the report data — utf-8 for text content, base64 for binary — so `file://` previews work without a server.
- Attachments render in the HTML report's test detail view (preview + download) and are persisted to run history (SQLite locally, or uploaded to remote history via presigned URLs).

### Vitest version requirement

The artifact API is **experimental and requires Vitest 4.0.11+**. The reporter works with Vitest `>= 3.0.0`; on older versions (or when `api.allowWrite` is disabled, which empties artifact attachments before reporting) attachments are silently omitted and the rest of the report is unaffected. Because the API may change without SemVer guarantees, pin your Vitest version when relying on artifact attachments.

```ts
import { recordArtifact } from 'vitest';

it('captures the failure screenshot', async (context) => {
  await recordArtifact(context.task, {
    type: 'my-suite:screenshot',
    attachments: [{ contentType: 'image/png', path: 'e2e/failure.png' }],
  });
});
```

## Viewing the Report

```bash
npx zen-reporter show
```
