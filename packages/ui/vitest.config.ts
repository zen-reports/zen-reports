import { defineConfig } from 'vitest/config';

/**
 * Vitest unit test configuration for the Zen UI package.
 * @returns {object} Vitest configuration running component and unit tests in a jsdom environment.
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['./tests/setup.ts'],
  },
});
