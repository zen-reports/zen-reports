import { fileURLToPath } from 'node:url';
import cSpellConfigs from '@cspell/eslint-plugin/configs';
import eslintReact from '@eslint-react/eslint-plugin';
import js from '@eslint/js';
import json from '@eslint/json';
import markdown from '@eslint/markdown';
import eslintConfigPrettier from 'eslint-config-prettier';
import tailwind from 'eslint-plugin-tailwindcss';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const cssConfigPath = fileURLToPath(new URL('./packages/ui/src/app.css', import.meta.url));

export default defineConfig([
  {
    ignores: [
      'dist',
      'packages/*/dist',
      'node_modules',
      'test-results',
      'test-results/',
      '**/test-results/',
      '.playwright',
      '.playwright/',
      '**/.playwright/',
      'playwright-report',
      'playwright-report/',
      '**/playwright-report/',
      'zen-report*',
      'zen-report*/',
      '**/zen-report*/',
      '**/coverage/**',
      '**/coverage-e2e/**',
      '**/coverage-combined/**',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,jsx,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    extends: [
      js.configs.recommended,
      eslintReact.configs.recommended,
      ...tseslint.configs.recommended,
    ],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['packages/ui/**/*.{js,mjs,cjs,ts,jsx,tsx}'],
    extends: [tailwind.configs['flat/recommended'] || tailwind.configs.recommended],
    settings: {
      tailwindcss: {
        cssConfigPath,
      },
    },
  },
  {
    files: ['**/*.json'],
    ignores: ['package-lock.json'],
    plugins: {
      json,
    },
    language: 'json/json',
    extends: ['json/recommended'],
  },
  {
    files: ['**/*.md'],
    ignores: ['.agents/**/*.md'],
    plugins: {
      markdown,
    },
    language: 'markdown/gfm',
    languageOptions: {
      frontmatter: 'yaml',
    },
    extends: ['markdown/recommended'],
  },
  eslintConfigPrettier,
  cSpellConfigs.recommended,
]);
