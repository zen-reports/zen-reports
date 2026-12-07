import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('getTagColor', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('returns a valid color scheme from TAG_COLORS', async () => {
    const { getTagColor, TAG_COLORS } = await import('../src/tagColors');
    const color = getTagColor('smoke');
    expect(TAG_COLORS).toContainEqual(color);
  });

  it('returns the same color scheme for the same tag across calls', async () => {
    const { getTagColor } = await import('../src/tagColors');
    const first = getTagColor('regression');
    const second = getTagColor('regression');
    expect(second).toBe(first);
  });

  it('cycles through TAG_COLORS after 10 unique tags', async () => {
    const { getTagColor } = await import('../src/tagColors');
    const colors = Array.from({ length: 12 }, (_, i) => getTagColor(`unique-tag-${i}`));
    expect(colors[0]).not.toBe(colors[1]);
    expect(colors[10]).toBe(colors[0]);
    expect(colors[11]).toBe(colors[1]);
  });
});
