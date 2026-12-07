import { describe, expect, it } from 'vitest';
import type { Attachment } from '../src/types/report';
import { extractVisualDiffPairs } from '../src/visualDiff';

describe('extractVisualDiffPairs', () => {
  const resolver = (att: Attachment) => att.path ?? null;

  it('returns empty array when attachments are empty', () => {
    expect(extractVisualDiffPairs([], resolver)).toEqual([]);
  });

  it('pairs actual, expected, and diff images by base name', () => {
    const attachments: Attachment[] = [
      { name: 'homepage-actual.png', contentType: 'image/png', path: '/img/actual.png' },
      { name: 'homepage-expected.png', contentType: 'image/png', path: '/img/expected.png' },
      { name: 'homepage-diff.png', contentType: 'image/png', path: '/img/diff.png' },
    ];

    expect(extractVisualDiffPairs(attachments, resolver)).toEqual([
      {
        name: 'homepage',
        actualUrl: '/img/actual.png',
        expectedUrl: '/img/expected.png',
        diffUrl: '/img/diff.png',
      },
    ]);
  });

  it('supports received and baseline naming conventions and extension-based image detection', () => {
    const attachments: Attachment[] = [
      { name: 'card-received.png', contentType: '', path: '/img/card-received.png' },
      { name: 'card-baseline.png', contentType: '', path: '/img/card-baseline.png' },
    ];

    expect(extractVisualDiffPairs(attachments, resolver)).toEqual([
      {
        name: 'card',
        actualUrl: '/img/card-received.png',
        expectedUrl: '/img/card-baseline.png',
        diffUrl: undefined,
      },
    ]);
  });

  it('ignores non-image attachments, null URLs, and incomplete pairs', () => {
    const attachments: Attachment[] = [
      { name: 'trace-actual.zip', contentType: 'application/zip', path: '/trace.zip' },
      { name: 'missing-url-actual.png', contentType: 'image/png', path: null },
      { name: 'only-actual.png', contentType: 'image/png', path: '/img/only-actual.png' },
      { name: 'random.png', contentType: 'image/png', path: '/img/random.png' },
    ];

    expect(extractVisualDiffPairs(attachments, resolver)).toEqual([]);
  });
});
