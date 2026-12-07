import { describe, expect, it } from 'vitest';
import { isPathContained } from '../src/pathUtils';

describe('isPathContained', () => {
  it('returns true when target equals root', () => {
    expect(isPathContained('/var/data', '/var/data', '/')).toBe(true);
    expect(isPathContained('/', '/', '/')).toBe(true);
  });

  it('returns true when target is inside root with POSIX separator', () => {
    expect(isPathContained('/var/data/file.txt', '/var/data', '/')).toBe(true);
    expect(isPathContained('/var/data/file.txt', '/', '/')).toBe(true);
  });

  it('returns false when target shares a prefix but is not inside root', () => {
    expect(isPathContained('/var/data-other/file.txt', '/var/data', '/')).toBe(false);
    expect(isPathContained('/etc/passwd', '/var/data', '/')).toBe(false);
  });

  it('handles Windows-style separators and drive roots', () => {
    expect(isPathContained('C:\\repo\\file.ts', 'C:\\repo', '\\')).toBe(true);
    expect(isPathContained('C:\\repo\\file.ts', 'C:\\', '\\')).toBe(true);
    expect(isPathContained('C:\\repo-other\\file.ts', 'C:\\repo', '\\')).toBe(false);
  });
});
