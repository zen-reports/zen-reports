import React, { useEffect, useRef, useState } from 'react';

export type ViewMode = 'slider' | 'side-by-side' | 'diff' | 'onion';

interface ViewModeSelectorProps {
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  hasDiffImage: boolean;
}

export const ViewModeSelector: React.FC<ViewModeSelectorProps> = ({
  mode,
  onModeChange,
  hasDiffImage,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicatorStyle, setIndicatorStyle] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    opacity: number;
  }>({ left: 0, top: 0, width: 0, height: 0, opacity: 0 });

  const modes: { id: ViewMode; label: string; icon: React.ReactNode; disabled?: boolean }[] = [
    {
      id: 'slider',
      label: 'Slider',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h8M8 12h8M8 17h8M12 3v18" />
        </svg>
      ),
    },
    {
      id: 'side-by-side',
      label: '2-Up',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 4.5v15m6-15v15m-12-15h18v15H3v-15z"
          />
        </svg>
      ),
    },
    {
      id: 'diff',
      label: 'Diff Overlay',
      disabled: false,
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
        </svg>
      ),
    },
    {
      id: 'onion',
      label: 'Onion Skin',
      icon: (
        <svg
          className="size-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
          />
        </svg>
      ),
    },
  ];

  useEffect(() => {
    const updateIndicator = () => {
      const container = containerRef.current;
      const activeButton = buttonsRef.current[mode];
      if (!container || !activeButton) return;

      const containerRect = container.getBoundingClientRect();
      const activeRect = activeButton.getBoundingClientRect();

      setIndicatorStyle({
        left: activeRect.left - containerRect.left - container.clientLeft,
        top: activeRect.top - containerRect.top - container.clientTop,
        width: activeRect.width,
        height: activeRect.height,
        opacity: 1,
      });
    };

    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [mode]);

  return (
    <div
      ref={containerRef}
      className="relative inline-flex shrink-0 items-center rounded-lg border border-border-default bg-surface-100 p-0.5 text-xs font-semibold shadow-2xs dark:bg-surface-950/70"
    >
      {/* Sliding Active Pill Indicator */}
      <div
        aria-hidden="true"
        style={{
          transform: `translate3d(${indicatorStyle.left}px, ${indicatorStyle.top}px, 0)`,
          width: `${indicatorStyle.width}px`,
          height: `${indicatorStyle.height}px`,
          opacity: indicatorStyle.opacity,
        }}
        className="pointer-events-none absolute top-0 left-0 rounded-md bg-canvas shadow-xs ring-1 ring-border-default/80 transition-all duration-250 ease-[cubic-bezier(0.2,0,0,1)] dark:bg-surface-200 dark:shadow-md dark:ring-1 dark:ring-white/20"
      />

      {modes.map((m) => {
        const active = mode === m.id;
        return (
          <button
            key={m.id}
            ref={(el) => {
              buttonsRef.current[m.id] = el;
            }}
            type="button"
            disabled={m.disabled}
            onClick={() => onModeChange(m.id)}
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors duration-150 ${
              active
                ? 'text-text-ink dark:text-text-on-primary'
                : 'text-text-body-mid hover:bg-surface-200/40 hover:text-text-ink dark:text-text-muted dark:hover:text-text-on-primary'
            } ${m.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}
            title={m.id === 'diff' && !hasDiffImage ? 'Uses CSS difference blend mode' : m.label}
          >
            {m.icon}
            <span>{m.label}</span>
          </button>
        );
      })}
    </div>
  );
};
