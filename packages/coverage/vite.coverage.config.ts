import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    ssr: true,
    lib: {
      entry: {
        index: resolve(import.meta.dirname, 'src/index.ts'),
        playwright: resolve(import.meta.dirname, 'src/playwright.ts'),
        vitest: resolve(import.meta.dirname, 'src/vitest.ts'),
        node: resolve(import.meta.dirname, 'src/node.ts'),
      },
      formats: ['es', 'cjs'],
      fileName: (format, entryName) => (format === 'es' ? `${entryName}.js` : `${entryName}.cjs`),
    },
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    minify: false,
    rollupOptions: {
      external: [
        /^node:.*/,
        'fs',
        'fs/promises',
        'path',
        'url',
        'module',
        'crypto',
        'child_process',
        'inspector',
        'inspector/promises',
        'v8',
        '@zen-reports/zen-core',
        '@playwright/test',
        'vitest',
        'vitest/node',
      ],
      output: {
        exports: 'named',
      },
    },
  },
});
