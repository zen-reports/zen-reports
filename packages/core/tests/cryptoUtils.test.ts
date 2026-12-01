import { expect, test } from 'vitest';
import { sha256Sync } from '../src/index';

test.describe('cryptoUtils', () => {
  test('sha256Sync produces correct deterministic hashes with hoisted constants', () => {
    expect(sha256Sync('hello world')).toBe(
      'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'
    );
    expect(sha256Sync('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});
