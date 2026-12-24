export type NotificationCategory = 'warning' | 'info' | 'error' | 'success';
export type NotificationScope = 'run' | 'system';

/** Severity level for a structured remote attachment upload notice. */
export type AttachmentNoticeSeverity = 'warning' | 'error';

/** Failure or skip category for a remote attachment upload attempt. */
export type AttachmentNoticeCategory =
  | 'size-limit'
  | 'missing-file'
  | 'presign-rejected'
  | 'presign-malformed'
  | 'upload-failed'
  | 'upload-timeout'
  | 'network-error';

/** Structured per-attachment notice captured when a remote upload is skipped or fails. */
export interface AttachmentNotice {
  severity: AttachmentNoticeSeverity;
  category: AttachmentNoticeCategory;
  reason: string;
  attachment: {
    name: string;
    sizeBytes?: number;
    testFile?: string;
    testTitle?: string;
    project?: string;
    testId?: string;
  };
}

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  scope?: NotificationScope;
  title: string;
  message?: string;
  timestamp?: number;
  runId?: string;
  runName?: string;
}

export interface NotificationState {
  read: boolean;
}

export interface UserNotificationPreferences {
  [id: string]: NotificationState;
}

/** Matches an explicit severity prefix (error, warning, or info) at the start of a system notice. */
const SEVERITY_PREFIX_RE = /^(error|warning|info):\s*/i;

/**
 * Extracts raw notification objects from the given report data and run id.
 *
 * System notices may carry an explicit severity prefix (`error:`, `warning:`,
 * or `info:`), which sets the notification category directly; unprefixed
 * notices fall back to keyword matching (`unreachable`/`failed` render as
 * warnings, everything else as info) so historical entries keep their severity.
 *
 * @param reportData - Active test report data payload.
 * @param effectiveRunId - Resolved execution run id string.
 * @returns Array of structured application notification items.
 */
export function extractNotificationsFromReport(
  reportData: import('./report.js').ReportData | null,
  effectiveRunId: string | null
): AppNotification[] {
  const items: AppNotification[] = [];
  const testRun = reportData?.testRun;
  const runId = effectiveRunId || 'current';
  const runName = testRun?.testRunName || runId;
  const timestamp = testRun?.summary?.startTime
    ? new Date(testRun.summary.startTime).getTime()
    : undefined;

  // 1. Config warnings (Run-scoped)
  const warnings = testRun?.configWarnings;
  if (warnings && warnings.length > 0) {
    warnings.forEach((warning, idx) => {
      const isInfo = warning.toLowerCase().startsWith('info:');
      const cleanMessage = isInfo ? warning.replace(/^info:\s*/i, '') : warning;

      items.push({
        id: `${runId}:config-warning:${idx}:${warning}`,
        category: isInfo ? 'info' : 'warning',
        scope: 'run',
        title: 'Configuration Notice',
        message: cleanMessage,
        timestamp,
        runId,
        runName,
      });
    });
  }

  // 2. System notices (System-scoped). A notice may carry an explicit severity
  // prefix ("error:", "warning:", or "info:") set by the reporter; unprefixed
  // notices fall back to keyword matching so historical entries still render.
  const systemNotices = testRun?.systemNotices;
  if (systemNotices && systemNotices.length > 0) {
    systemNotices.forEach((notice, idx) => {
      const severityMatch = notice.match(SEVERITY_PREFIX_RE);
      let category: NotificationCategory;
      let cleanMessage: string;
      if (severityMatch) {
        category = severityMatch[1].toLowerCase() as NotificationCategory;
        cleanMessage = notice.replace(SEVERITY_PREFIX_RE, '');
      } else {
        const lowered = notice.toLowerCase();
        const isWarning = lowered.includes('unreachable') || lowered.includes('failed');
        category = isWarning ? 'warning' : 'info';
        cleanMessage = notice;
      }

      items.push({
        id: `system:${idx}:${notice}`,
        category,
        scope: 'system',
        title: category === 'info' ? 'System Notice' : 'System Alert',
        message: cleanMessage,
        timestamp,
        runId,
        runName,
      });
    });
  }

  return items;
}
