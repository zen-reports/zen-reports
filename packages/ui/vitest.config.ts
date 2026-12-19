import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Vitest unit test configuration for the Zen UI package.
 * @returns {object} Vitest configuration running component and unit tests in a jsdom environment.
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    // Reuse jsdom per worker while keeping per-file module isolation (avoids 51x env creation).
    pool: 'vmThreads',
    globals: true,
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/**/*.d.ts'],
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
});
