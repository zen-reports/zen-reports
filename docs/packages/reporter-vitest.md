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

## Viewing the Report

```bash
npx zen-reporter show
```
