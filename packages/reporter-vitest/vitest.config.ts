import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from './src/lib/reporter.ts';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/sample.test.ts'],
        },
      },
      {
        test: {
          name: 'insights',
          include: ['tests/insights.test.ts'],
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
