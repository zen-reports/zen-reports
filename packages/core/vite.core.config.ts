import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    ssr: true,
    lib: {
      entry: resolve(import.meta.dirname, 'src/index.ts'),
      formats: ['cjs'],
      fileName: () => 'index.cjs',
    },
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    minify: false,
    rollupOptions: {
      external: [
        /^node:.*/,
        'fs',
        'path',
        'readline',
        'os',
        'crypto',
        'url',
        'events',
        'stream',
        'util',
        'child_process',
        '@playwright/test/reporter',
      ],
      output: {
        exports: 'named',
      },
    },
  },
});
