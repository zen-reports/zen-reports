import type { ZenReporterOptions } from './types/config.js';

/**
 * Identity helper for typing a Zen Reports configuration object.
 *
 * Returns the object unchanged; its only purpose is to give `zen.config.ts` /
 * `zen.config.js` files editor autocomplete and compile-time type checking
 * against {@linkcode ZenReporterOptions}. Use it as the default export of the
 * config file:
 *
 * ```ts
 * import { defineConfig } from '@zen-reports/zen-reporter-playwright';
 *
 * export default defineConfig({
 *   projectName: 'Web App E2E',
 *   history: {
 *     mode: 'remote',
 *     serverUrl: process.env.ZEN_SERVER_URL,
 *     apiKey: process.env.ZEN_SERVER_API_KEY,
 *   },
 * });
 * ```
 *
 * @param options - Zen Reports reporter options.
 * @returns The same options object, typed as {@linkcode ZenReporterOptions}.
 */
export function defineConfig(options: ZenReporterOptions): ZenReporterOptions {
  return options;
}
