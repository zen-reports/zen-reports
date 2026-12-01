import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from './src/lib/reporter.ts';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: [
            'tests/sample.test.ts',
            'tests/reporter.test.ts',
            'tests/config.spec.ts',
            'tests/annotations.test.ts',
            'tests/retry.test.ts',
            'tests/nested-suite.test.ts',
            'tests/std-output.test.ts',
          ],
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
          include: ['tests/failures.test.ts', 'tests/interrupted.test.ts'],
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
