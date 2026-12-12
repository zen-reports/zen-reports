export interface InfoTooltipProps {
  text: string;
  isFirst?: boolean;
  isLast?: boolean;
  position?: 'top' | 'bottom';
  className?: string;
}

/**
 * Renders an informational icon with a hover or keyboard-focus tooltip for metric explanations and contextual details.
 */
export function InfoTooltip({
  text,
  isFirst = false,
  isLast = false,
  position = 'bottom',
  className = '',
}: InfoTooltipProps) {
  const tooltipPosClass = isLast
    ? 'right-0 translate-x-0'
    : isFirst
      ? 'left-0 translate-x-0'
      : 'left-1/2 -translate-x-1/2';

  const arrowPosClass = isLast
    ? 'right-2.5 translate-x-0'
    : isFirst
      ? 'left-2.5 translate-x-0'
      : 'left-1/2 -translate-x-1/2';

  const isTop = position === 'top';

  return (
    <div
      className={`group relative inline-flex items-center ${className}`}
      aria-label={text}
      tabIndex={0}
    >
      <svg
        aria-hidden="true"
        className="size-3.5 shrink-0 cursor-help text-accent-blue"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z"
        />
      </svg>
      <div
        className={`pointer-events-none absolute z-50 hidden w-64 rounded-md border border-(--color-tooltip-border) bg-(--color-tooltip-bg) p-2.5 text-left text-xs leading-relaxed wrap-break-word whitespace-normal text-(--color-tooltip-text) shadow-lg group-focus-within:block group-hover:block ${
          isTop ? 'bottom-full mb-2' : 'top-full mt-2'
        } ${tooltipPosClass}`}
      >
        {text}
        <div
          className={`absolute border-4 border-transparent ${
            isTop
              ? 'top-full -mt-1 border-t-(--color-tooltip-bg)'
              : 'bottom-full -mb-1 border-b-(--color-tooltip-bg)'
          } ${arrowPosClass}`}
        />
      </div>
    </div>
  );
}

export default InfoTooltip;
