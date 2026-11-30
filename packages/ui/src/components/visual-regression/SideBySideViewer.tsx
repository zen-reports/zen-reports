import React from 'react';

interface SideBySideViewerProps {
  actualUrl: string;
  expectedUrl: string;
  actualLabel?: string;
  expectedLabel?: string;
}

export const SideBySideViewer: React.FC<SideBySideViewerProps> = ({
  actualUrl,
  expectedUrl,
  actualLabel = 'Actual / Received',
  expectedLabel = 'Expected / Baseline',
}) => {
  return (
    <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
      {/* Expected */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-border-default bg-surface-50 p-3 dark:border-border-default/50 dark:bg-surface-100/30">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
            {expectedLabel}
          </span>
        </div>
        <div className="flex max-h-[60vh] items-center justify-center overflow-hidden rounded bg-surface-950 p-1">
          <img
            src={expectedUrl}
            alt={expectedLabel}
            className="max-h-[58vh] w-auto rounded object-contain"
          />
        </div>
      </div>

      {/* Actual */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-border-default bg-surface-50 p-3 dark:border-border-default/50 dark:bg-surface-100/30">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
            {actualLabel}
          </span>
        </div>
        <div className="flex max-h-[60vh] items-center justify-center overflow-hidden rounded bg-surface-950 p-1">
          <img
            src={actualUrl}
            alt={actualLabel}
            className="max-h-[58vh] w-auto rounded object-contain"
          />
        </div>
      </div>
    </div>
  );
};
