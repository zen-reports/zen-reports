import { defineConfig } from 'vitest/config';
import { ZenVitestReporter } from './src/lib/reporter.ts';

export default defineConfig({
  test: {
    // Run workers serially: the SQLite/report-heavy tests contend on I/O when
    // files run in parallel, occasionally tipping past the default 5s timeout.
    // Serial execution keeps the suite stable and still completes in seconds.
    maxWorkers: 1,
    projects: [
      {
        test: {
          name: 'unit',
          tags: [
            { name: 'reporter', description: 'Unit tests for the ZenVitestReporter itself' },
            { name: 'attachment', description: 'Attachment fixture tests' },
            { name: 'config', description: 'Reporter configuration resolution tests' },
            { name: 'annotations', description: 'Annotation, skip and todo fixtures' },
            { name: 'retry', description: 'Retry behavior fixtures' },
            { name: 'nested-suite', description: 'Nested describe block fixtures' },
            { name: 'std-output', description: 'Console output capture fixtures' },
          ],
          include: [
            'tests/reporter.test.ts',
            'tests/coverage-wiring.test.ts',
            'tests/attachments.test.ts',
            'tests/artifacts-fixture.test.ts',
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
          tags: [
            { name: 'insights', description: 'Insights dashboard fixtures' },
            { name: 'flaky', description: 'Tests that intentionally flap across runs' },
          ],
          include: ['tests/insights.test.ts', 'tests/flaky.test.ts'],
        },
      },
      {
        test: {
          name: 'failures',
          tags: [
            { name: 'failures', description: 'Intentionally failing fixtures' },
            { name: 'interrupted', description: 'Interruption fixtures' },
          ],
          include: ['tests/failures.test.ts', 'tests/interrupted.test.ts'],
        },
      },
    ],
    reporters: [new ZenVitestReporter()],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts'],
    },
  },
});
