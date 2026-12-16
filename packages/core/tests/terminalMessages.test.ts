import { expect, test } from 'vitest';
import { formatZenMessage } from '../src/index';

/**
 * Runs a callback with process.stderr.isTTY forced to a specific value,
 * restoring the original property descriptor afterwards.
 *
 * @param value - The isTTY value to force for the duration of the callback.
 * @param callback - Function to run while the property is forced.
 * @returns {void}
 */
function withStderrIsTTY(value: boolean | undefined, callback: () => void): void {
  const descriptor = Object.getOwnPropertyDescriptor(process.stderr, 'isTTY');
  Object.defineProperty(process.stderr, 'isTTY', { value, configurable: true });
  try {
    callback();
  } finally {
    if (descriptor) {
      Object.defineProperty(process.stderr, 'isTTY', descriptor);
    } else {
      Reflect.deleteProperty(process.stderr, 'isTTY');
    }
  }
}

test('formats plain prefixed messages when stderr is not a TTY', () => {
  withStderrIsTTY(false, () => {
    expect(formatZenMessage('error', 'boom')).toBe('[Zen Reports Error] boom');
    expect(formatZenMessage('warning', 'careful')).toBe('[Zen Reports Warning] careful');
  });
});

test('colors the severity prefix when stderr is a TTY', () => {
  withStderrIsTTY(true, () => {
    expect(formatZenMessage('error', 'boom')).toBe('\x1b[31m[Zen Reports Error]\x1b[0m boom');
    expect(formatZenMessage('warning', 'careful')).toBe(
      '\x1b[33m[Zen Reports Warning]\x1b[0m careful'
    );
  });
});
