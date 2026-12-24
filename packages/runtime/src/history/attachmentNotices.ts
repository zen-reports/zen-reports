import type { AttachmentNotice, AttachmentNoticeSeverity } from '@zen-reports/zen-core';

/** Maximum number of individual attachment entries named in one aggregated notice string. */
const MAX_NAMED_ATTACHMENTS = 3;

/**
 * Formats one attachment notice into a concise fragment including its reason and optional test title.
 *
 * @param notice - Structured attachment upload notice to describe.
 * @returns Human-readable entry such as `screenshot.png (500.00 MiB..., test "captures login")`.
 */
function formatAttachmentEntry(notice: AttachmentNotice): string {
  const details = notice.attachment.testTitle
    ? `${notice.reason}, test "${notice.attachment.testTitle}"`
    : notice.reason;
  return `${notice.attachment.name} (${details})`;
}

/**
 * Builds the single aggregated run-level notice string for one severity bucket.
 *
 * @param severity - Severity bucket (`'warning'` for skipped uploads, `'error'` for failed uploads).
 * @param notices - All notices sharing this severity (must be non-empty).
 * @returns Prefixed notice string suitable for `systemNotices` and notification extraction.
 */
function formatSeverityGroup(
  severity: AttachmentNoticeSeverity,
  notices: AttachmentNotice[]
): string {
  const count = notices.length;
  const noun = count === 1 ? 'attachment' : 'attachments';
  const displayed = notices.slice(0, MAX_NAMED_ATTACHMENTS).map(formatAttachmentEntry);
  const remaining = count - displayed.length;
  const listText =
    remaining > 0 ? `${displayed.join(', ')}, and ${remaining} more` : displayed.join(', ');

  if (severity === 'warning') {
    return `warning:Skipped ${count} ${noun} during remote upload: ${listText}.`;
  }
  return `error:${count} ${noun} failed to upload during remote ingestion: ${listText}.`;
}

/**
 * Aggregates per-attachment upload notices into at most two run-level notice strings
 * (one `warning:` summary for skipped attachments and one `error:` summary for failed uploads).
 *
 * @param notices - Structured per-attachment upload notices for a run.
 * @returns Zero, one, or two severity-prefixed aggregated notice strings.
 */
export function aggregateAttachmentNotices(notices: AttachmentNotice[]): string[] {
  if (!notices || notices.length === 0) {
    return [];
  }

  const warnings: AttachmentNotice[] = [];
  const errors: AttachmentNotice[] = [];

  for (const notice of notices) {
    if (notice.severity === 'warning') {
      warnings.push(notice);
    } else {
      errors.push(notice);
    }
  }

  const aggregated: string[] = [];
  if (warnings.length > 0) {
    aggregated.push(formatSeverityGroup('warning', warnings));
  }
  if (errors.length > 0) {
    aggregated.push(formatSeverityGroup('error', errors));
  }
  return aggregated;
}
