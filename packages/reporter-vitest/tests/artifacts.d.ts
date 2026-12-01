/**
 * Typed registration of the custom artifact type used by
 * `tests/artifacts-fixture.test.ts` (module augmentation).
 *
 * `recordArtifact` only accepts artifacts whose `type` is declared in the
 * `TestArtifactRegistry` (built-ins or custom registrations).
 */
import type { TestArtifactBase } from 'vitest';

declare module 'vitest' {
  interface TestArtifactRegistry {
    'attachment:screenshot': TestArtifactBase & {
      type: 'attachment:screenshot';
    };
  }
}
