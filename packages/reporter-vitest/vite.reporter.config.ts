import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    ssr: true,
    lib: {
      entry: resolve(import.meta.dirname, 'src/lib/reporter.ts'),
      name: 'ZenReporterVitest',
      formats: ['es', 'cjs'],
      fileName: (format) => (format === 'es' ? 'reporter.js' : 'reporter.cjs'),
    },
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      external: [
        'fs',
        'path',
        'os',
        'crypto',
        'url',
        'vitest',
        '@duckdb/node-api',
        '@zen-reports/zen-core',
        '@zen-reports/zen-cli',
        'picocolors',
      ],
      output: {
        exports: 'named',
      },
    },
  },
});
