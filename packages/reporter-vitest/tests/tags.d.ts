/**
 * Typed Vitest tag declarations (module augmentation).
 *
 * Augmenting `TestTags` makes the `tags: [...]` options on tests type-checked
 * against the per-project tag definitions in `vitest.config.ts` (Vitest
 * would otherwise accept any string).
 */
import 'vitest';

declare module 'vitest' {
  interface TestTags {
    tags:
      | 'reporter'
      | 'attachment'
      | 'config'
      | 'annotations'
      | 'retry'
      | 'nested-suite'
      | 'std-output'
      | 'insights'
      | 'flaky'
      | 'failures'
      | 'interrupted';
  }
}
