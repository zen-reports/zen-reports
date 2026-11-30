import React, { useState, useRef, useEffect, useCallback } from 'react';

interface ImageSliderViewerProps {
  actualUrl: string;
  expectedUrl: string;
  actualLabel?: string;
  expectedLabel?: string;
}

export const ImageSliderViewer: React.FC<ImageSliderViewerProps> = ({
  actualUrl,
  expectedUrl,
  actualLabel = 'Actual / Received',
  expectedLabel = 'Expected / Baseline',
}) => {
  const [sliderPos, setSliderPos] = useState<number>(50);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const updateContainerWidth = useCallback(() => {
    if (containerRef.current) {
      setContainerWidth(containerRef.current.clientWidth);
    }
  }, []);

  useEffect(() => {
    updateContainerWidth();
    const observer = new ResizeObserver(() => updateContainerWidth());
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }
    return () => observer.disconnect();
  }, [updateContainerWidth]);

  const updatePosition = useCallback((clientX: number) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    let percentage = (x / rect.width) * 100;
    if (percentage < 0) percentage = 0;
    if (percentage > 100) percentage = 100;
    setSliderPos(percentage);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDragging(true);
    updatePosition(e.clientX);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updatePosition(e.clientX);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  return (
    <div className="flex w-full flex-col gap-2">
      {/* Container */}
      <div
        ref={containerRef}
        className="relative flex max-h-[70vh] w-full cursor-ew-resize items-center justify-center overflow-hidden rounded-lg border border-border-default bg-surface-950 select-none dark:border-border-default/50"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        {/* Bottom Layer: Actual (Received) Image */}
        <img
          src={actualUrl}
          alt={actualLabel}
          onLoad={updateContainerWidth}
          className="pointer-events-none block h-auto max-h-[70vh] w-full object-contain"
        />

        {/* Top Layer: Expected (Baseline) Image with Clipping */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden"
          style={{ width: `${sliderPos}%` }}
        >
          <img
            src={expectedUrl}
            alt={expectedLabel}
            onLoad={updateContainerWidth}
            className="pointer-events-none block h-auto max-h-[70vh] object-contain"
            style={{
              width: containerWidth > 0 ? `${containerWidth}px` : '100%',
              maxWidth: 'none',
            }}
          />
        </div>

        {/* Slider Divider Line & Handle */}
        <div
          className="pointer-events-none absolute inset-y-0 z-10 flex w-0.5 items-center justify-center bg-white shadow-[0_0_8px_rgba(0,0,0,0.6)]"
          style={{ left: `${sliderPos}%` }}
        >
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border-default bg-white text-xs font-bold text-text-ink shadow-lg dark:bg-surface-100 dark:text-text-on-primary">
            <svg
              className="size-4 text-text-body-mid"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.5}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l-3 3 3 3m8-6l3 3-3 3" />
            </svg>
          </div>
        </div>

        {/* Accessible Range Input */}
        <input
          type="range"
          min="0"
          max="100"
          value={sliderPos}
          onChange={(e) => setSliderPos(Number(e.target.value))}
          className="sr-only"
          aria-label="Visual Diff Slider"
        />

        {/* Top Labels */}
        <div className="pointer-events-none absolute top-3 left-3 z-20 rounded bg-black/60 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-xs">
          {expectedLabel}
        </div>
        <div className="pointer-events-none absolute top-3 right-3 z-20 rounded bg-black/60 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-xs">
          {actualLabel}
        </div>
      </div>
    </div>
  );
};
