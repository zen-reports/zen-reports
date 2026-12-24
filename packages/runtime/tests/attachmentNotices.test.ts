import { describe, expect, it } from 'vitest';
import type { AttachmentNotice } from '@zen-reports/zen-core';
import { aggregateAttachmentNotices } from '../src/history/attachmentNotices.js';

/**
 * Helper to create a minimal structured attachment notice for aggregation tests.
 *
 * @param severity - Notice severity (`warning` or `error`).
 * @param name - Attachment display name.
 * @param reason - Human-readable reason string.
 * @param testTitle - Optional test title for linkage context.
 * @returns Populated `AttachmentNotice`.
 */
function makeNotice(
  severity: 'warning' | 'error',
  name: string,
  reason: string,
  testTitle?: string
): AttachmentNotice {
  return {
    severity,
    category: severity === 'warning' ? 'size-limit' : 'upload-failed',
    reason,
    attachment: {
      name,
      ...(testTitle ? { testTitle } : {}),
    },
  };
}

describe('aggregateAttachmentNotices', () => {
  it('returns an empty array when given no notices', () => {
    expect(aggregateAttachmentNotices([])).toEqual([]);
  });

  it('produces singular wording for one warning and one error', () => {
    const result = aggregateAttachmentNotices([
      makeNotice('warning', 'screenshot.png', 'exceeds limit', 'captures login'),
      makeNotice('error', 'trace.zip', 'upload timed out after 300s', 'user can log in'),
    ]);

    expect(result).toEqual([
      'warning:Skipped 1 attachment during remote upload: screenshot.png (exceeds limit, test "captures login").',
      'error:1 attachment failed to upload during remote ingestion: trace.zip (upload timed out after 300s, test "user can log in").',
    ]);
  });

  it('groups by severity and caps enumerated names at 3 with "and N more"', () => {
    const result = aggregateAttachmentNotices([
      makeNotice('warning', 'a.png', 'reason a'),
      makeNotice('warning', 'b.png', 'reason b'),
      makeNotice('warning', 'c.png', 'reason c'),
      makeNotice('warning', 'd.png', 'reason d'),
      makeNotice('warning', 'e.png', 'reason e'),
      makeNotice('error', 'f.zip', 'reason f'),
    ]);

    expect(result).toHaveLength(2);
    expect(result[0]).toBe(
      'warning:Skipped 5 attachments during remote upload: a.png (reason a), b.png (reason b), c.png (reason c), and 2 more.'
    );
    expect(result[1]).toBe(
      'error:1 attachment failed to upload during remote ingestion: f.zip (reason f).'
    );
  });

  it('returns only one notice when all records share a severity', () => {
    const result = aggregateAttachmentNotices([
      makeNotice('error', 'a.zip', 'HTTP 500'),
      makeNotice('error', 'b.zip', 'HTTP 502'),
    ]);

    expect(result).toEqual([
      'error:2 attachments failed to upload during remote ingestion: a.zip (HTTP 500), b.zip (HTTP 502).',
    ]);
  });
});
