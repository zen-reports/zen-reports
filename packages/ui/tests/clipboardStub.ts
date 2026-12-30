import { vi } from 'vitest';

/**
 * Installs a clipboard mock on the global navigator whose writeText resolves immediately.
 * @returns {void}
 */
export function stubClipboard(): void {
  Object.assign(navigator, {
    clipboard: { writeText: vi.fn(() => Promise.resolve()) },
  });
}
