import { afterEach, describe, expect, it, vi } from 'vitest';

import { copyToClipboard } from '../src/utils/clipboard';

/**
 * Defines a mock Clipboard API on the global navigator for the duration of a test.
 * @param writeText - Mocked implementation of navigator.clipboard.writeText
 * @returns {void}
 */
function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
    writable: true,
  });
}

describe('copyToClipboard', () => {
  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  it('returns false for empty text without touching the Clipboard API', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    await expect(copyToClipboard('')).resolves.toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('resolves true when navigator.clipboard.writeText succeeds', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    await expect(copyToClipboard('hello')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('resolves false when navigator.clipboard.writeText rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    stubClipboard(writeText);

    await expect(copyToClipboard('hello')).resolves.toBe(false);
  });

  it('returns false when the Clipboard API is unavailable', async () => {
    await expect(copyToClipboard('hello')).resolves.toBe(false);
  });
});
