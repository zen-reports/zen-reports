import type { Attachment } from './types/report.js';

export interface VisualDiffPair {
  actualUrl: string;
  expectedUrl: string;
  diffUrl?: string;
  name?: string;
}

/**
 * Scans an array of test attachments and pairs matching actual, expected (baseline), and diff images for visual regression comparison.
 *
 * @param attachments - Test case attachment models.
 * @param getAttachmentUrl - Resolver function returning image URLs from attachments.
 * @returns Array of paired VisualDiffPair structures.
 */
export function extractVisualDiffPairs(
  attachments: Attachment[],
  getAttachmentUrl: (att: Attachment) => string | null
): VisualDiffPair[] {
  if (!attachments || attachments.length === 0) return [];

  const pairs: VisualDiffPair[] = [];
  const groups = new Map<
    string,
    { actualUrl?: string; expectedUrl?: string; diffUrl?: string; name: string }
  >();

  for (const att of attachments) {
    const url = getAttachmentUrl(att);
    if (!url) continue;
    if (
      !(att.contentType && att.contentType.startsWith('image/')) &&
      !/\.(png|jpe?g|gif|webp|svg)$/i.test(att.name || att.path || '')
    ) {
      continue;
    }

    const name = att.name || '';
    let baseName = name;
    let type: 'actual' | 'expected' | 'diff' | null = null;

    if (
      /-actual(\.png)?$/i.test(name) ||
      /-received(\.png)?$/i.test(name) ||
      /actual/i.test(name)
    ) {
      type = 'actual';
      baseName = name.replace(/-(actual|received)(\.png)?$/i, '');
    } else if (
      /-expected(\.png)?$/i.test(name) ||
      /-baseline(\.png)?$/i.test(name) ||
      /expected|baseline/i.test(name)
    ) {
      type = 'expected';
      baseName = name.replace(/-(expected|baseline)(\.png)?$/i, '');
    } else if (/-diff(\.png)?$/i.test(name) || /diff/i.test(name)) {
      type = 'diff';
      baseName = name.replace(/-diff(\.png)?$/i, '');
    }

    if (type) {
      if (!groups.has(baseName)) {
        groups.set(baseName, { name: baseName });
      }

      const g = groups.get(baseName)!;

      if (type === 'actual') g.actualUrl = url;
      if (type === 'expected') g.expectedUrl = url;
      if (type === 'diff') g.diffUrl = url;
    }
  }

  for (const g of groups.values()) {
    if (g.actualUrl && g.expectedUrl) {
      pairs.push({
        actualUrl: g.actualUrl,
        expectedUrl: g.expectedUrl,
        diffUrl: g.diffUrl,
        name: g.name,
      });
    }
  }

  return pairs;
}
