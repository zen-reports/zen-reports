export interface CurrentRunMissingNoticeProps {
  className?: string;
}

/**
 * Displays a notice when the active run is not present in persisted history.
 *
 * @param props - Component props.
 * @param props.className - Optional additional classes for container spacing/sizing.
 * @returns The rendered notice banner.
 */
export function CurrentRunMissingNotice({ className = '' }: CurrentRunMissingNoticeProps) {
  return (
    <div
      className={`rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-text-body-mid dark:text-text-muted ${className}`.trim()}
    >
      Current run is not in history (history disabled or not yet saved).
    </div>
  );
}

export default CurrentRunMissingNotice;
