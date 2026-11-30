import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from './src/lib/reporter.ts';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/sample.test.ts', 'tests/reporter.test.ts', 'tests/config.spec.ts'],
        },
      },
      {
        test: {
          name: 'insights',
          include: ['tests/insights.test.ts', 'tests/flaky.test.ts'],
        },
      },
      {
        test: {
          name: 'failures',
          include: ['tests/failures.test.ts'],
        },
      },
      {
        test: {
          name: 'std-output',
          include: ['tests/std-output.test.ts'],
        },
      },
      {
        test: {
          name: 'retry',
          include: ['tests/retry.test.ts'],
        },
      },
      {
        test: {
          name: 'annotations',
          include: ['tests/annotations.test.ts'],
        },
      },
    ],
    reporters: [
      'default',
      new ZenVitestReporter({
        outputDir: 'zen-report',
        projectName: 'zen-reporter-vitest',
      }),
    ],
  },
});
