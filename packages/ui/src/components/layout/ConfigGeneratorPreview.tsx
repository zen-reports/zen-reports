import type { MutableRefObject, RefObject } from 'react';
import { escapeHTML, highlightSyntaxLine } from '@zen-reports/zen-core/browser';
import type { ConfigLine } from './configGeneratorHelpers';

/** Indicator geometry for the segmented TypeScript/JavaScript switcher. */
export interface TabIndicatorStyle {
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
}

/** Props for the code preview column of the Config Generator modal. */
export interface ConfigGeneratorPreviewProps {
  format: 'ts' | 'js';
  setFormat: (format: 'ts' | 'js') => void;
  isVitest: boolean;
  copied: boolean;
  handleCopy: () => void;
  configLines: ConfigLine[];
  tabsContainerRef: RefObject<HTMLDivElement | null>;
  tabButtonsRef: MutableRefObject<Record<'ts' | 'js', HTMLButtonElement | null>>;
  tabIndicator: TabIndicatorStyle;
}

/**
 * Renders the right-hand generated config preview panel with a segmented TypeScript/JavaScript
 * switcher, copy button, and syntax-highlighted line diff viewer.
 *
 * @param props - Active format, copy handler, highlighted config lines, and tab indicator refs.
 * @returns The rendered code preview panel.
 */
export function ConfigGeneratorPreview({
  format,
  setFormat,
  isVitest,
  copied,
  handleCopy,
  configLines,
  tabsContainerRef,
  tabButtonsRef,
  tabIndicator,
}: ConfigGeneratorPreviewProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border-default bg-surface-100/60 dark:bg-surface-950">
      {/* Code Header Bar */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-default bg-surface-50 px-3 py-2 dark:bg-surface-950">
        {/* Left: Segmented File Switcher with Smooth Sliding Indicator */}
        <div className="flex items-center gap-2.5">
          <div
            ref={tabsContainerRef}
            className="relative inline-flex h-8.5 shrink-0 items-center rounded-lg border border-border-default bg-surface-100 p-0.5 shadow-2xs dark:bg-surface-950/70"
          >
            {/* Sliding Indicator */}
            <div
              aria-hidden="true"
              style={{
                transform: `translate3d(${tabIndicator.left}px, ${tabIndicator.top}px, 0)`,
                width: `${tabIndicator.width}px`,
                height: `${tabIndicator.height}px`,
                opacity: tabIndicator.opacity,
              }}
              className="pointer-events-none absolute top-0 left-0 rounded-md bg-canvas shadow-xs ring-1 ring-border-default/80 transition-all duration-250 ease-[cubic-bezier(0.2,0,0,1)] dark:bg-surface-200 dark:shadow-md dark:ring-1 dark:ring-white/20"
            />

            <button
              ref={(el) => {
                tabButtonsRef.current.ts = el;
              }}
              type="button"
              onClick={() => setFormat('ts')}
              className={`relative z-10 flex h-full cursor-pointer items-center px-3 font-sans text-xs transition-colors duration-150 ${
                format === 'ts'
                  ? 'font-bold text-text-ink dark:text-text-on-primary'
                  : 'font-medium text-text-body-mid hover:bg-surface-200/40 hover:text-text-ink dark:text-text-muted dark:hover:text-text-on-primary'
              }`}
            >
              TypeScript (.ts)
            </button>

            <button
              ref={(el) => {
                tabButtonsRef.current.js = el;
              }}
              type="button"
              onClick={() => setFormat('js')}
              className={`relative z-10 flex h-full cursor-pointer items-center px-3 font-sans text-xs transition-colors duration-150 ${
                format === 'js'
                  ? 'font-bold text-text-ink dark:text-text-on-primary'
                  : 'font-medium text-text-body-mid hover:bg-surface-200/40 hover:text-text-ink dark:text-text-muted dark:hover:text-text-on-primary'
              }`}
            >
              JavaScript (.js)
            </button>
          </div>
        </div>

        {/* Right: Copy Button */}
        <button
          type="button"
          onClick={handleCopy}
          title={`Copy clean runnable ${isVitest ? 'Vitest' : 'Playwright'} config`}
          className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow-xs transition-colors ${
            copied
              ? 'bg-success-500 text-white dark:text-surface-950'
              : 'bg-accent-blue text-text-on-primary hover:bg-accent-blue/90 dark:text-surface-950'
          }`}
        >
          {copied ? (
            <>
              <svg
                className="size-4 text-white dark:text-surface-950"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
              <span>Copied!</span>
            </>
          ) : (
            <>
              <svg
                className="size-4 text-text-on-primary dark:text-surface-950"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75"
                />
              </svg>
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      {/* Syntax Highlighted Resultant Code Viewer */}
      <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-text-ink dark:text-slate-200">
        <pre className="w-fit min-w-full font-mono whitespace-pre">
          {configLines.map((line, idx) => {
            const highlighted = highlightSyntaxLine(
              line.text,
              format === 'ts' ? 'typescript' : 'javascript'
            );

            const bgClass = line.isChanged
              ? 'bg-accent-blue/15 dark:bg-accent-blue/15 border-l-2 border-accent-blue'
              : 'border-l-2 border-transparent hover:bg-surface-200 dark:hover:bg-surface-200/50';

            return (
              <div
                /* eslint-disable-next-line @eslint-react/no-array-index-key */
                key={`cfg-line-${idx}`}
                className={`flex items-start gap-2 px-3 py-0.5 font-mono ${bgClass} transition-colors`}
              >
                <span
                  className="flex-1 whitespace-pre"
                  /* eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml */
                  dangerouslySetInnerHTML={{
                    __html: highlighted || escapeHTML(line.text) || '&nbsp;',
                  }}
                />
              </div>
            );
          })}
        </pre>
      </div>
    </div>
  );
}
