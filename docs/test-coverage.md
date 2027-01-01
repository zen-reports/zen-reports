# Test Coverage

This document describes the test coverage setup and commands for running coverage across all packages in the Zen Reports monorepo.

## Overview by Package

| Package                                     | Runner              | Coverage Provider                      | Output Directory                         |
| :------------------------------------------ | :------------------ | :------------------------------------- | :--------------------------------------- |
| `@zen-reports/zen-core`                     | Vitest              | `@vitest/coverage-v8`                  | `packages/core/coverage/`                |
| `@zen-reports/zen-coverage`                 | Vitest              | `@vitest/coverage-v8`                  | `packages/coverage/coverage/`            |
| `@zen-reports/zen-runtime`                  | Vitest              | `@vitest/coverage-v8`                  | `packages/runtime/coverage/`             |
| `@zen-reports/zen-cli`                      | Vitest              | `@vitest/coverage-v8`                  | `packages/cli/coverage/`                 |
| `@zen-reports/zen-ui` (unit)                | Vitest (`jsdom`)    | `@vitest/coverage-v8`                  | `packages/ui/coverage/`                  |
| `@zen-reports/zen-ui` (E2E)                 | Playwright          | `@zen-reports/zen-coverage/playwright` | `packages/ui/coverage-e2e/`              |
| `@zen-reports/zen-ui` (combined)            | Vitest + Playwright | `@zen-reports/zen-coverage` merger     | `packages/ui/coverage-combined/`         |
| `@zen-reports/zen-reporter-vitest` (`unit`) | Vitest              | `@vitest/coverage-v8`                  | `packages/reporter-vitest/coverage/`     |
| `@zen-reports/zen-reporter-playwright`      | Playwright          | `c8` (Node V8)                         | `packages/reporter-playwright/coverage/` |

---

## Coverage Scripts & Commands

All coverage scripts are defined in the root `package.json`:

### Run All Vitest Coverage

```bash
npm run test:coverage
```

Runs `test:core:coverage`, `test:runtime:coverage`, `test:cli:coverage`, and `test:ui:coverage` in parallel, followed by `test:vt:coverage`.

### Per-Package Commands

- **`@zen-reports/zen-core`**

  ```bash
  npm run test:core:coverage
  ```

  Outputs to `packages/core/coverage/`.

- **`@zen-reports/zen-runtime`**

  ```bash
  npm run test:runtime:coverage
  ```

  Outputs to `packages/runtime/coverage/`.

- **`@zen-reports/zen-cli`**

  ```bash
  npm run test:cli:coverage
  ```

  Outputs to `packages/cli/coverage/`.

- **`@zen-reports/zen-ui` (Unit / Component)**

  ```bash
  npm run test:ui:coverage
  ```

  Outputs to `packages/ui/coverage/`.

- **`@zen-reports/zen-ui` (Playwright E2E)**

  ```bash
  npm run test:ui:e2e:coverage
  ```

  Sets `ZEN_UI_COVERAGE=1` to collect V8 browser coverage via `@zen-reports/zen-coverage/playwright` and outputs to `packages/ui/coverage-e2e/`.

- **`@zen-reports/zen-ui` (Combined Unit + E2E)**

  ```bash
  npm run test:ui:combined:coverage
  ```

  Runs both `test:ui:coverage` and `test:ui:e2e:coverage`, then merges `packages/ui/coverage/coverage-final.json` and `packages/ui/coverage-e2e/coverage-final.json` using `packages/ui/scripts/merge-coverage.mjs` (`@zen-reports/zen-coverage`) into `packages/ui/coverage-combined/`.

- **`@zen-reports/zen-reporter-vitest`**

  ```bash
  npm run test:vt:coverage
  ```

  Scoped to `--project unit` (excluding `insights` and `failures` projects, which contain intentional failure/flaky fixtures). Outputs to `packages/reporter-vitest/coverage/`.

- **`@zen-reports/zen-reporter-playwright`**

  ```bash
  npm run test:pw:coverage
  ```

  Runs `c8` over the passing reporter/unit specs (`reporter.spec.ts`, `config.spec.ts`, `attachmentAdapter.spec.ts`, `exportFilename.spec.ts`, `progressPrinter.spec.ts`, `generateHtmlReport.spec.ts`) and outputs to `packages/reporter-playwright/coverage/`.

---

## Configuration Files

- **Vitest**: `packages/core/vitest.config.ts`, `packages/coverage/vitest.config.ts`, `packages/runtime/vitest.config.ts`, `packages/cli/vitest.config.ts`, `packages/ui/vitest.config.ts`, `packages/reporter-vitest/vitest.config.ts`
- **UI E2E & Merge**: `packages/ui/e2e/coverage-config.ts`, `packages/ui/e2e/coverage-fixture.ts`, `packages/ui/e2e/global-teardown.ts`, `packages/ui/scripts/merge-coverage.mjs`
- **ESLint Ignores**: `coverage/**`, `packages/*/coverage/**`, `**/coverage-e2e/**`, and `**/coverage-combined/**` are ignored in `eslint.config.mjs`.

## Using `@zen-reports/zen-coverage/vitest` in Consumer Projects

To emit canonical `CoverageReportPayload` reports (`schemaVersion: 1`) for `zen-reports` history sync, set Vitest's `test.coverage.provider` to `'custom'` with `customProviderModule: '@zen-reports/zen-coverage/vitest'` (Vitest's stock `provider: 'v8'` outputs Istanbul JSON rather than `CoverageReportPayload`):

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    reporters: [['@zen-reports/zen-reporter-vitest', { coverage: { enabled: true } }]],
    coverage: {
      enabled: true,
      provider: 'custom',
      customProviderModule: '@zen-reports/zen-coverage/vitest',
      reporter: ['text', 'html', 'json'],
      include: ['src/**/*.ts'],
      thresholds: { lines: 80, statements: 80 },
    },
  },
});
```

### Line percentages read higher than `@vitest/coverage-v8` (Phase 1)

Covered-line attribution matches V8 exactly, but Phase 1 detects executable lines heuristically (per line) rather than via AST statement extraction. Object-property lines, continuation lines, and import/export statements therefore count as executable, so `linesPct` reads higher than the stock v8 provider's Istanbul-based percentage on files with multi-line declarations or barrel re-exports. Phase 2 replaces the heuristic with AST span mapping to align counting with `@vitest/coverage-v8`.
