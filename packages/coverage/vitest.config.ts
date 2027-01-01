import { defineConfig } from 'vitest/config';

/**
 * Vitest configuration for `@zen-reports/zen-coverage` unit tests.
 * @returns Vitest configuration object.
 */
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
});
