import React, { useState } from 'react';

interface DiffHighlightViewerProps {
  actualUrl: string;
  expectedUrl: string;
  diffUrl?: string;
  actualLabel?: string;
  expectedLabel?: string;
}

export const DiffHighlightViewer: React.FC<DiffHighlightViewerProps> = ({
  actualUrl,
  expectedUrl,
  diffUrl,
  actualLabel = 'Actual / Received',
  expectedLabel = 'Expected / Baseline',
}) => {
  const [useCssBlend, setUseCssBlend] = useState<boolean>(!diffUrl);

  return (
    <div className="flex w-full flex-col gap-3">
      {diffUrl && (
        <div className="flex items-center justify-end gap-2 text-xs">
          <label className="flex cursor-pointer items-center gap-1.5 text-text-body-mid select-none dark:text-text-muted">
            <input
              type="checkbox"
              checked={useCssBlend}
              onChange={(e) => setUseCssBlend(e.target.checked)}
              className="rounded border-border-default text-ink focus:ring-ink"
            />
            <span>Use CSS Difference Blend Mode</span>
          </label>
        </div>
      )}

      <div className="relative flex max-h-[70vh] w-full items-center justify-center overflow-hidden rounded-lg border border-border-default bg-surface-950 p-2 select-none dark:border-border-default/50">
        {!useCssBlend && diffUrl ? (
          <img
            src={diffUrl}
            alt="Playwright Diff Artifact"
            className="block max-h-[66vh] w-auto rounded object-contain"
          />
        ) : (
          <div className="relative flex max-h-[66vh] items-center justify-center">
            {/* Base Image */}
            <img
              src={actualUrl}
              alt={actualLabel}
              className="block max-h-[66vh] w-auto rounded object-contain"
            />
            {/* Top Overlay with mix-blend-mode difference */}
            <img
              src={expectedUrl}
              alt={expectedLabel}
              className="pointer-events-none absolute top-0 left-0 block size-full max-h-[66vh] rounded object-contain"
              style={{ mixBlendMode: 'difference' }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

interface OnionSkinViewerProps {
  actualUrl: string;
  expectedUrl: string;
  actualLabel?: string;
  expectedLabel?: string;
}

export const OnionSkinViewer: React.FC<OnionSkinViewerProps> = ({
  actualUrl,
  expectedUrl,
  actualLabel = 'Actual',
  expectedLabel = 'Expected',
}) => {
  const [opacity, setOpacity] = useState<number>(50);

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex items-center justify-between rounded-lg border border-border-default bg-surface-100/50 p-2.5 text-xs dark:border-border-default/50 dark:bg-surface-200/20">
        <span className="font-medium text-text-body-mid dark:text-text-muted">
          Opacity: {opacity}% ({expectedLabel} over {actualLabel})
        </span>
        <div className="flex w-1/2 max-w-xs items-center gap-3">
          <span className="font-mono text-[11px] text-text-body-mid">0%</span>
          <input
            type="range"
            min="0"
            max="100"
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="w-full cursor-pointer appearance-none rounded-lg accent-accent-blue onion-opacity-slider"
          />
          <span className="font-mono text-[11px] text-text-body-mid">100%</span>
        </div>
      </div>

      <div className="relative flex max-h-[70vh] w-full items-center justify-center overflow-hidden rounded-lg border border-border-default bg-surface-950 p-2 select-none dark:border-border-default/50">
        <div className="relative flex max-h-[66vh] items-center justify-center">
          {/* Base: Actual Image */}
          <img
            src={actualUrl}
            alt={actualLabel}
            className="block max-h-[66vh] w-auto rounded object-contain"
          />
          {/* Top: Expected Image with Dynamic Opacity */}
          <img
            src={expectedUrl}
            alt={expectedLabel}
            className="pointer-events-none absolute top-0 left-0 block size-full max-h-[66vh] rounded object-contain transition-opacity duration-75"
            style={{ opacity: opacity / 100 }}
          />
        </div>
      </div>
    </div>
  );
};
