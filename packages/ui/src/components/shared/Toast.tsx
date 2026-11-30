import { useEffect, useRef, useState } from 'react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastNotification {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
}

export interface ToastProps {
  notification: ToastNotification | null;
  onDismiss: () => void;
  className?: string;
}

/**
 * Reusable Toast notification component.
 * Positioned fixed or absolute with auto-dismiss timer and hover pause.
 *
 * @param props - Component props containing notification, dismiss callback, and optional className.
 * @returns Toast notification element, or null when notification is empty.
 */
export default function Toast({ notification, onDismiss, className = '' }: ToastProps) {
  const [isHovered, setIsHovered] = useState(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!notification) return;

    const duration =
      notification.duration ??
      (notification.type === 'error' ? 4500 : notification.type === 'warning' ? 5000 : 3200);

    if (!isHovered) {
      const timer = setTimeout(() => {
        onDismissRef.current();
      }, duration);

      return () => {
        clearTimeout(timer);
      };
    }
  }, [notification, isHovered]);

  if (!notification) return null;

  const isSuccess = notification.type === 'success';
  const isError = notification.type === 'error';
  const isWarning = notification.type === 'warning';

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`fixed top-26 left-1/2 z-50 flex w-full max-w-md -translate-x-1/2 animate-in items-start gap-3 rounded-lg border p-3.5 shadow-xl backdrop-blur-md transition-all duration-200 fade-in slide-in-from-top-3 ${
        isSuccess
          ? 'border-success-500 bg-surface-50 text-text-ink ring-1 shadow-success-500/10 ring-success-500/20 dark:bg-surface-200 dark:text-text-on-primary'
          : isError
            ? 'border-danger-500 bg-surface-50 text-text-ink ring-1 shadow-danger-500/15 ring-danger-500/20 dark:bg-surface-200 dark:text-text-on-primary'
            : isWarning
              ? 'border-amber-500 bg-surface-50 text-text-ink ring-1 shadow-amber-500/15 ring-amber-500/20 dark:bg-surface-200 dark:text-text-on-primary'
              : 'border-border-default bg-surface-50 text-text-ink shadow-2xl dark:bg-surface-200 dark:text-text-on-primary'
      } ${className}`}
    >
      <div className="shrink-0 pt-0.5">
        {isSuccess && (
          <div className="flex size-5 items-center justify-center rounded-full bg-success-500 text-white shadow-xs">
            <svg
              className="size-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={3}
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
        )}
        {isError && (
          <div className="flex size-5 items-center justify-center rounded-full bg-danger-500 text-white shadow-xs">
            <svg
              className="size-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={3}
            >
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
        )}
        {isWarning && (
          <div className="flex size-5 items-center justify-center rounded-full bg-amber-500 text-white shadow-xs">
            <svg
              className="size-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
              />
            </svg>
          </div>
        )}
        {!isSuccess && !isError && !isWarning && (
          <div className="flex size-5 items-center justify-center rounded-full bg-accent-blue text-white shadow-xs">
            <svg
              className="size-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={3}
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <h4 className="text-xs leading-tight font-bold text-text-ink dark:text-text-on-primary">
          {notification.title}
        </h4>
        {notification.message && (
          <p className="mt-1 text-xs leading-relaxed wrap-break-word text-text-body-mid dark:text-text-muted">
            {notification.message}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={onDismiss}
        className="-mt-1 -mr-1 shrink-0 cursor-pointer rounded-md p-1 text-text-muted transition-colors hover:bg-surface-200 hover:text-text-ink dark:hover:text-text-on-primary"
        aria-label="Dismiss notification"
      >
        <svg
          className="size-3.5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  );
}
