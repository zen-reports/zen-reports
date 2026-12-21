import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const coreSrcEntry = fileURLToPath(new URL('../core/src/index.ts', import.meta.url));

/**
 * Vitest unit test configuration for the Zen runtime package.
 *
 * @returns {object} Vitest configuration aliasing the zen-core workspace package to its
 * TypeScript source for hermetic unit testing.
 */
export default defineConfig({
  resolve: {
    alias: [{ find: /^@zen-reports\/zen-core$/, replacement: coreSrcEntry }],
  },
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts'],
    },
  },
});
