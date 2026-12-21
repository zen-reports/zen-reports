# Test Coverage

This document describes the test coverage setup and commands for running coverage across all packages in the Zen Reports monorepo.

## Overview by Package

| Package                                     | Runner              | Coverage Provider                | Output Directory                         |
| :------------------------------------------ | :------------------ | :------------------------------- | :--------------------------------------- |
| `@zen-reports/zen-core`                     | Vitest              | `@vitest/coverage-v8`            | `packages/core/coverage/`                |
| `@zen-reports/zen-runtime`                  | Vitest              | `@vitest/coverage-v8`            | `packages/runtime/coverage/`             |
| `@zen-reports/zen-cli`                      | Vitest              | `@vitest/coverage-v8`            | `packages/cli/coverage/`                 |
| `@zen-reports/zen-ui` (unit)                | Vitest (`jsdom`)    | `@vitest/coverage-v8`            | `packages/ui/coverage/`                  |
| `@zen-reports/zen-ui` (E2E)                 | Playwright          | `monocart-coverage-reports` (V8) | `packages/ui/coverage-e2e/`              |
| `@zen-reports/zen-ui` (combined)            | Vitest + Playwright | `istanbul-lib-coverage` merge    | `packages/ui/coverage-combined/`         |
| `@zen-reports/zen-reporter-vitest` (`unit`) | Vitest              | `@vitest/coverage-v8`            | `packages/reporter-vitest/coverage/`     |
| `@zen-reports/zen-reporter-playwright`      | Playwright          | `c8` (Node V8)                   | `packages/reporter-playwright/coverage/` |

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

  Sets `ZEN_UI_COVERAGE=1` to collect V8 browser coverage via `monocart-coverage-reports` and outputs to `packages/ui/coverage-e2e/`.

- **`@zen-reports/zen-ui` (Combined Unit + E2E)**

  ```bash
  npm run test:ui:combined:coverage
  ```

  Runs both `test:ui:coverage` and `test:ui:e2e:coverage`, then merges `packages/ui/coverage/coverage-final.json` and `packages/ui/coverage-e2e/coverage-final.json` using `packages/ui/scripts/merge-coverage.mjs` into `packages/ui/coverage-combined/`.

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

- **Vitest**: `packages/core/vitest.config.ts`, `packages/runtime/vitest.config.ts`, `packages/cli/vitest.config.ts`, `packages/ui/vitest.config.ts`, `packages/reporter-vitest/vitest.config.ts`
- **UI E2E & Merge**: `packages/ui/e2e/coverage-config.ts`, `packages/ui/e2e/coverage-fixture.ts`, `packages/ui/e2e/global-teardown.ts`, `packages/ui/scripts/merge-coverage.mjs`
- **ESLint Ignores**: `**/coverage/**`, `**/coverage-e2e/**`, and `**/coverage-combined/**` are ignored in `eslint.config.mjs`.
