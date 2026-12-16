import Kbd from '@/components/shared/Kbd';
import type { AppNotification } from '@zen-reports/zen-core/browser';

export interface NotificationsBannerProps {
  notifications: AppNotification[];
  unreadCount: number;
  onOpenNotifications: () => void;
  className?: string;
}

/**
 * Banner displayed on summary view when run-scoped or system-pertinent notifications exist,
 * providing direct visibility and quick access to the notification center modal.
 *
 * @param props.notifications - List of all pertinent notifications.
 * @param props.unreadCount - Number of unread notifications.
 * @param props.onOpenNotifications - Callback to open the full notification center modal.
 * @param props.className - Optional extra classes for container styling.
 * @returns React functional component rendering the notifications banner.
 */
export default function NotificationsBanner({
  notifications,
  unreadCount,
  onOpenNotifications,
  className = '',
}: NotificationsBannerProps) {
  if (!notifications || notifications.length === 0) {
    return null;
  }

  const hasErrors = notifications.some((n) => n.category === 'error');
  const hasWarnings = notifications.some((n) => n.category === 'warning');

  // Choose styling by severity priority: error (danger) > warning > info. Every
  // color is a semantic design token redefined per theme (Bamboo/Lotus/Oasis) and
  // per dark/light mode in app.css, so the banner stays legible and on-palette in
  // every theme and mode combination.
  let containerColor = 'border-accent-blue/30 bg-accent-blue/5 text-accent-blue';
  let iconColor = 'text-accent-blue';

  if (hasWarnings) {
    containerColor =
      'border-warning-500/30 bg-warning-500/10 text-warning-600 dark:text-warning-500';
    iconColor = 'text-warning-600 dark:text-warning-500';
  }

  if (hasErrors) {
    containerColor = 'border-danger-500/30 bg-danger-500/10 text-danger-600 dark:text-danger-500';
    iconColor = 'text-danger-600 dark:text-danger-500';
  }

  // Select the highest-severity item as the primary headline (error > warning > info)
  const primaryNotice =
    notifications.find((n) => n.category === 'error') ??
    notifications.find((n) => n.category === 'warning') ??
    notifications[0];
  const moreCount = notifications.length - 1;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-md border p-3.5 shadow-2xs transition-colors ${containerColor} ${className}`}
      role="alert"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <svg
          className={`size-5 shrink-0 ${iconColor}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.75}
        >
          {hasErrors || hasWarnings ? (
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
            />
          ) : (
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z"
            />
          )}
        </svg>

        <div className="truncate text-xs leading-snug font-medium sm:text-sm">
          <span className="mr-1.5 font-bold">{primaryNotice.title}:</span>
          <span>{primaryNotice.message || 'Notification recorded for this execution.'}</span>
          {moreCount > 0 && (
            <span className="ml-2 font-normal opacity-80">
              (+{moreCount} more {moreCount === 1 ? 'notice' : 'notices'})
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenNotifications}
          className="group inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-default/60 bg-surface-50 px-2.5 py-1 text-xs font-semibold text-text-ink transition-colors hover:bg-surface-100 dark:bg-surface-200 dark:text-text-on-primary dark:hover:bg-surface-100"
          title="Open Notifications (o)"
          aria-label="Open Notifications"
        >
          <span>View All</span>
          {unreadCount > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-warning-600 px-1 text-[10px] font-bold text-white dark:text-surface-950">
              {unreadCount}
            </span>
          )}
          <Kbd size="sm" variant="keycap" flat className="ml-0.5">
            O
          </Kbd>
        </button>
      </div>
    </div>
  );
}
