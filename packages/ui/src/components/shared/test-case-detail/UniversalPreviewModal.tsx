import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import BaseModal from '../BaseModal';
import type { Attachment } from '@zen-reports/zen-core/browser';
import type { AttemptView } from './AttemptView';
import { detectLanguage, highlightSyntaxLine } from '@zen-reports/zen-core/browser';

export interface UniversalPreviewItem {
  id: string;
  type: 'text' | 'image' | 'video' | 'binary';
  title: string;
  subtitle?: string;
  url?: string;
  lines?: string[];
  content?: string;
  isLoading?: boolean;
  error?: string | null;
  downloadFileName?: string;
  downloadUrl?: string;
  contentType?: string;
  attachment?: Attachment;
  language?: string;
}

export interface UniversalPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: UniversalPreviewItem[];
  initialIndex?: number;
}

export function isImageAttachment(att: Attachment): boolean {
  return (
    (att.contentType && att.contentType.startsWith('image/')) ||
    /\.(png|jpe?g|gif|webp|svg)$/i.test(att.name || att.path || '')
  );
}

export function isVideoAttachment(att: Attachment): boolean {
  return (
    (att.contentType && att.contentType.startsWith('video/')) ||
    /\.(mp4|webm|ogg|ogv|mov|avi)$/i.test(att.name || att.path || '')
  );
}

export function isTextAttachment(att: Attachment): boolean {
  return (
    (att.contentType && att.contentType.startsWith('text/')) ||
    /\.(txt|log|json|csv|html|xml|md|yaml|yml|js|ts|jsx|tsx|css)$/i.test(att.name || att.path || '')
  );
}

export function isArchiveAttachment(att: Attachment): boolean {
  return (
    (att.contentType &&
      /(zip|tar|gzip|x-tar|x-gzip|x-7z-compressed|x-rar-compressed|x-bzip2|vnd\.rar)/i.test(
        att.contentType
      )) ||
    /\.(zip|tar(\.gz|\.bz2|\.xz)?|tgz|gz|7z|rar|bz2|xz)$/i.test(att.name || att.path || '')
  );
}

/**
 * Resolves the display filename with appropriate file extension for any attachment.
 *
 * @param att - Attachment object.
 * @returns Human-readable file name guaranteed to include its extension if known.
 */
export function getAttachmentDisplayName(att: Attachment): string {
  const displayName = att.name || 'Attachment';

  // 1. If displayName already has a valid file extension, do not append another extension
  if (/\.[a-zA-Z0-9]{1,8}$/.test(displayName)) {
    return displayName;
  }

  // 2. Check if att.path has a clear file extension
  if (att.path) {
    const cleanPath = att.path.split('?')[0].split('#')[0];
    const lastPart = cleanPath.substring(cleanPath.lastIndexOf('/') + 1);
    const dotIdx = lastPart.lastIndexOf('.');
    if (dotIdx !== -1) {
      const ext = lastPart.substring(dotIdx);
      if (!displayName.toLowerCase().endsWith(ext.toLowerCase())) {
        return `${displayName}${ext}`;
      }
      return displayName;
    }
  }

  // 3. Fallback to MIME type extension resolution
  if (att.contentType) {
    const mime = att.contentType.toLowerCase();
    if (mime === 'application/zip') return `${displayName}.zip`;
    if (mime === 'image/png') return `${displayName}.png`;
    if (mime === 'image/jpeg') return `${displayName}.jpg`;
    if (mime === 'image/webp') return `${displayName}.webp`;
    if (mime === 'image/svg+xml') return `${displayName}.svg`;
    if (mime === 'video/webm') return `${displayName}.webm`;
    if (mime === 'video/mp4') return `${displayName}.mp4`;
    if (mime === 'text/plain') return `${displayName}.txt`;
    if (mime === 'text/markdown') return `${displayName}.md`;
    if (mime === 'application/json') return `${displayName}.json`;
    if (mime === 'text/html') return `${displayName}.html`;
  }

  return displayName;
}

export function buildAttemptPreviewItems(
  attempt: AttemptView,
  attachments: Attachment[],
  getAttachmentUrl: (att: Attachment) => string | null
): UniversalPreviewItem[] {
  const items: UniversalPreviewItem[] = [];

  if (attempt.stdout && attempt.stdout.length > 0) {
    items.push({
      id: 'stdout',
      type: 'text',
      title: 'Standard Output (stdout)',
      subtitle: 'Log',
      lines: attempt.stdout,
      downloadFileName: 'test-stdout.log',
      language: 'plain',
    });
  }

  if (attempt.stderr && attempt.stderr.length > 0) {
    items.push({
      id: 'stderr',
      type: 'text',
      title: 'Standard Error (stderr)',
      subtitle: 'Error Log',
      lines: attempt.stderr,
      downloadFileName: 'test-stderr.log',
      language: 'plain',
    });
  }

  attachments.forEach((att, idx) => {
    const url = getAttachmentUrl(att) || undefined;
    let type: 'text' | 'image' | 'video' | 'binary' = 'binary';
    let subtitle = 'File';

    if (isImageAttachment(att)) {
      type = 'image';
      subtitle = 'Image';
    } else if (isVideoAttachment(att)) {
      type = 'video';
      subtitle = 'Video';
    } else if (isTextAttachment(att)) {
      type = 'text';
      subtitle = 'Text';
    } else if (isArchiveAttachment(att)) {
      subtitle = 'Archive';
    }

    let initialContent: string | undefined = undefined;
    if (att.body) {
      if (type === 'text') {
        initialContent = att.body;
      } else {
        try {
          initialContent = atob(att.body);
        } catch {
          initialContent = att.body;
        }
      }
    }

    const displayName = getAttachmentDisplayName(att);

    const language =
      type === 'text'
        ? detectLanguage(att.name || att.path || undefined, att.contentType)
        : undefined;

    items.push({
      id: `att-${idx}-${att.name || att.path || 'file'}`,
      type,
      title: displayName,
      subtitle,
      url,
      downloadUrl: url,
      downloadFileName: displayName || (type === 'text' ? 'attachment.txt' : 'attachment'),
      contentType: att.contentType,
      lines: initialContent ? initialContent.split('\n') : undefined,
      attachment: att,
      language,
    });
  });

  return items;
}

/**
 * Universal preview modal supporting text logs, syntax-highlighted code files, images,
 * video players, and binary attachments with carousel navigation and search filtering.
 *
 * @param props - Modal component properties.
 * @param props.isOpen - Whether the preview modal is open.
 * @param props.onClose - Callback triggered when the modal is closed.
 * @param props.items - List of preview items / attachments to navigate across.
 * @param props.initialIndex - Starting index in the items list when the modal opens.
 * @returns The rendered preview modal component, or null if isOpen is false or no active item.
 */
export function UniversalPreviewModal({
  isOpen,
  onClose,
  items,
  initialIndex = 0,
}: UniversalPreviewModalProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [loadedContents, setLoadedContents] = useState<
    Record<
      string,
      { content?: string; lines?: string[]; isLoading?: boolean; error?: string | null }
    >
  >({});
  const [searchTerm, setSearchTerm] = useState('');
  const [copied, setCopied] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [mediaErrors, setMediaErrors] = useState<Record<string, boolean>>({});
  const modalContainerRef = useRef<HTMLDivElement>(null);

  /**
   * Renders a uniform fallback message when an image or video attachment cannot be loaded.
   * @param mediaKind - Media type label shown in the helper description.
   * @returns Fallback UI element.
   */
  const renderMediaErrorFallback = (mediaKind: 'image' | 'video') => (
    <div className="flex flex-col items-center justify-center p-6 text-center text-slate-300">
      <p className="text-sm font-medium text-white">Attachment file could not be loaded</p>
      <p className="mt-1 text-xs text-slate-400">
        The {mediaKind} may be missing, moved, or unavailable in standalone mode.
      </p>
    </div>
  );

  // Sync initialIndex when modal opens or initialIndex changes
  const [prevSyncProps, setPrevSyncProps] = useState({
    isOpen,
    initialIndex,
    itemsLength: items.length,
  });
  if (
    prevSyncProps.isOpen !== isOpen ||
    prevSyncProps.initialIndex !== initialIndex ||
    prevSyncProps.itemsLength !== items.length
  ) {
    setPrevSyncProps({ isOpen, initialIndex, itemsLength: items.length });
    if (isOpen) {
      setCurrentIndex(Math.max(0, Math.min(initialIndex, items.length - 1)));
      setSearchTerm('');
      setZoomLevel(1);
    }
  }

  const activeItem = items[currentIndex] || null;

  // Reset zoom & search term when switching active item
  const [prevCurrentIndex, setPrevCurrentIndex] = useState(currentIndex);
  if (prevCurrentIndex !== currentIndex) {
    setPrevCurrentIndex(currentIndex);
    setZoomLevel(1);
    setSearchTerm('');
  }

  // Lazy-load text content if needed for text items
  const activeItemId = activeItem?.id;
  const activeItemUrl = activeItem?.url;
  const activeItemType = activeItem?.type;
  const activeItemLines = activeItem?.lines;
  const activeItemContent = activeItem?.content;

  useEffect(() => {
    if (!isOpen || !activeItem || activeItemType !== 'text') return;

    // Check if lines or content are already available in item
    if (activeItemLines || activeItemContent) return;

    // Check if item is already loaded or loading in cache
    const existingCache = loadedContents[activeItem.id];
    if (existingCache) return;

    if (!activeItemUrl) return;

    const controller = new AbortController();

    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setLoadedContents((prev) => ({
          ...prev,
          [activeItem.id]: { isLoading: true, error: null },
        }));
      }
    });

    fetch(activeItemUrl, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        const contentType = res.headers.get('content-type') || '';
        // If SPA router falls back to index.html (text/html) when attachment file is missing or not served:
        if (
          contentType.includes('text/html') &&
          !activeItemUrl.endsWith('.html') &&
          !activeItemUrl.endsWith('.htm')
        ) {
          throw new Error('Attachment file not found (server returned HTML SPA fallback page)');
        }
        return res.text();
      })
      .then((text) => {
        if (!controller.signal.aborted) {
          setLoadedContents((prev) => ({
            ...prev,
            [activeItem.id]: {
              content: text,
              lines: text.split('\n'),
              isLoading: false,
              error: null,
            },
          }));
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || err.name === 'AbortError') return;
        setLoadedContents((prev) => ({
          ...prev,
          [activeItem.id]: {
            isLoading: false,
            error: err.message || 'Failed to load text content',
          },
        }));
      });

    return () => {
      controller.abort();
    };
  }, [
    isOpen,
    activeItem,
    activeItemId,
    activeItemUrl,
    activeItemType,
    activeItemLines,
    activeItemContent,
    loadedContents,
  ]);

  // Derived state for current item text content
  const currentTextState = useMemo(() => {
    if (!activeItem || activeItem.type !== 'text') {
      return { lines: [], isLoading: false, error: null };
    }

    if (activeItem.lines) {
      return { lines: activeItem.lines, isLoading: false, error: null };
    }

    if (activeItem.content) {
      return { lines: activeItem.content.split('\n'), isLoading: false, error: null };
    }

    const cached = loadedContents[activeItem.id];
    if (cached) {
      return {
        lines: cached.lines || (cached.content ? cached.content.split('\n') : []),
        isLoading: Boolean(cached.isLoading),
        error: cached.error || null,
      };
    }

    return {
      lines: [],
      isLoading: Boolean(activeItem.isLoading || activeItem.url),
      error: activeItem.error || null,
    };
  }, [activeItem, loadedContents]);

  // Filter text lines based on search term
  const filteredLines = useMemo(() => {
    if (
      !isOpen ||
      !activeItem ||
      activeItem.type !== 'text' ||
      currentTextState.isLoading ||
      currentTextState.error
    ) {
      return [];
    }
    const lines = currentTextState.lines;
    if (!searchTerm.trim()) {
      return lines.map((text, index) => ({ originalLineNum: index + 1, text }));
    }
    const lower = searchTerm.toLowerCase();
    return lines
      .map((text, index) => ({ originalLineNum: index + 1, text }))
      .filter((line) => line.text.toLowerCase().includes(lower));
  }, [isOpen, activeItem, currentTextState, searchTerm]);

  // Navigation Handlers
  const handlePrev = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
    }
  }, [currentIndex]);

  const handleNext = useCallback(() => {
    if (currentIndex < items.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    }
  }, [currentIndex, items.length]);

  // Keyboard navigation & shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Do not navigate slides if typing inside input, textarea, select, or editable elements
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const key = e.key.toLowerCase();

      if (e.key === 'ArrowLeft' || key === 'p') {
        if (items.length > 1) {
          e.preventDefault();
          e.stopPropagation();
          handlePrev();
        }
      } else if (e.key === 'ArrowRight' || key === 'n') {
        if (items.length > 1) {
          e.preventDefault();
          e.stopPropagation();
          handleNext();
        }
      } else if (key === 'f') {
        const searchInput = modalContainerRef.current?.querySelector<HTMLInputElement>(
          'input[data-search-input="true"]'
        );
        if (searchInput) {
          e.preventDefault();
          e.stopPropagation();
          searchInput.focus();
          searchInput.select();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, items.length, handlePrev, handleNext]);

  const modalShortcuts = useMemo(() => {
    const list = [];
    if (items.length > 1) {
      list.push(
        { keyDesc: ['P', '←'], label: 'previous artifact' },
        { keyDesc: ['N', '→'], label: 'next artifact' }
      );
    }
    if (activeItem?.type === 'text') {
      list.push({ keyDesc: 'F', label: 'find in artifact' });
    }
    return list;
  }, [items.length, activeItem?.type]);

  if (!isOpen || !activeItem) return null;

  const downloadUrl = activeItem.downloadUrl || activeItem.url;
  const downloadFileName = activeItem.downloadFileName || activeItem.title || 'attachment';

  const handleCopy = () => {
    if (currentTextState.lines.length > 0) {
      navigator.clipboard.writeText(currentTextState.lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownload = () => {
    if (downloadUrl) {
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = downloadFileName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } else if (currentTextState.lines.length > 0) {
      const blob = new Blob([currentTextState.lines.join('\n')], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadFileName;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-5xl"
      maxHeightClass="h-[85vh]"
      shortcuts={modalShortcuts}
      title={
        <div className="flex min-w-0 items-center gap-2.5 pr-2">
          <h4 className="truncate text-base font-bold text-text-ink dark:text-text-on-primary">
            {activeItem.title}
          </h4>

          {/* Subtitle / Type Badge (always next to title) */}
          {activeItem.subtitle && (
            <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-accent-blue/10 px-2.5 py-0.5 text-xs font-medium text-accent-blue">
              {activeItem.subtitle}
            </span>
          )}

          {/* Item Count / Lines Badge */}
          {activeItem.type === 'text' && !currentTextState.isLoading && !currentTextState.error && (
            <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-surface-200 px-2.5 pt-1 pb-0.5 font-mono text-xs font-medium text-text-body-mid dark:bg-surface-200/50">
              {currentTextState.lines.length} lines
            </span>
          )}
        </div>
      }
      headerActions={
        <div className="flex items-center gap-2.5">
          {/* Previous / Next Navigation & Counter Group */}
          {items.length > 1 && (
            <div className="flex items-center gap-2 border-r border-border-default pr-2.5">
              <span className="shrink-0 text-xs font-medium text-text-body-mid dark:text-text-muted">
                {currentIndex + 1} of {items.length}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={handlePrev}
                  disabled={currentIndex <= 0}
                  className="cursor-pointer rounded-md p-1.5 text-text-body-mid transition-colors hover:bg-surface-100 hover:text-text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:text-text-muted dark:hover:bg-surface-200/50 dark:hover:text-text-on-primary"
                  title="Previous artifact (← or p)"
                >
                  <svg
                    className="size-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={currentIndex >= items.length - 1}
                  className="cursor-pointer rounded-md p-1.5 text-text-body-mid transition-colors hover:bg-surface-100 hover:text-text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:text-text-muted dark:hover:bg-surface-200/50 dark:hover:text-text-on-primary"
                  title="Next artifact (→ or n)"
                >
                  <svg
                    className="size-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>
          )}

          {/* Download Button */}
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-accent-blue px-3 py-1.5 text-xs font-semibold text-text-on-primary shadow-xs transition-colors hover:bg-accent-blue/90 dark:text-surface-950"
            title="Download file"
          >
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
                d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
              />
            </svg>
            <span className="hidden sm:inline">Download</span>
          </button>
        </div>
      }
    >
      {/* Modal Content Body Viewport */}
      <div ref={modalContainerRef} className="flex h-full min-h-0 flex-col">
        {/* VIEWPORT 1: TEXT LOG VIEWPORT */}
        {activeItem.type === 'text' && (
          <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-md border border-border-default bg-surface-100 dark:border-border-subtle dark:bg-surface-950">
            {/* Text Viewer Context Toolbar */}
            {!currentTextState.isLoading && !currentTextState.error && (
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-default bg-surface-50 px-3 py-2 dark:border-border-subtle dark:bg-surface-100/50">
                {/* Search Bar */}
                <div className="relative max-w-xs flex-1 sm:max-w-sm">
                  <svg
                    className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-text-muted"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                    />
                  </svg>
                  <input
                    type="text"
                    placeholder="Search log... (f)"
                    data-search-input="true"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full rounded-md border border-border-default bg-canvas py-1 pr-7 pl-8.5 text-xs text-text-ink placeholder:text-text-muted focus:border-accent-blue focus:outline-hidden dark:border-border-subtle dark:bg-surface-200/50 dark:text-text-on-primary"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-sm font-bold text-text-muted hover:text-text-ink"
                    >
                      ×
                    </button>
                  )}
                </div>

                {/* Copy All Button */}
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-canvas px-2.5 py-1 text-xs font-semibold text-text-ink shadow-xs transition-colors hover:bg-surface-100 dark:border-border-subtle dark:bg-surface-200/50 dark:text-text-on-primary dark:hover:bg-surface-200"
                >
                  {copied ? (
                    <>
                      <svg
                        className="size-3.5 text-success-600 dark:text-success-500"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-success-600 dark:text-success-500">Copied!</span>
                    </>
                  ) : (
                    <>
                      <svg
                        className="size-3.5 text-text-body-mid dark:text-text-muted"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                        />
                      </svg>
                      Copy All
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-text-ink dark:text-slate-200">
              {currentTextState.isLoading ? (
                <div className="flex h-full min-h-60 items-center justify-center gap-3 text-text-body-mid dark:text-text-muted">
                  <svg
                    className="size-5 animate-spin text-accent-blue"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    />
                  </svg>
                  <span>Loading log content...</span>
                </div>
              ) : currentTextState.error ? (
                <div className="flex h-full min-h-60 items-center justify-center p-4">
                  <div className="max-w-md rounded-md border border-danger-500/20 bg-danger-500/10 p-4 text-center text-xs text-danger-600 dark:text-danger-400">
                    <p className="mb-1 font-semibold">Error Loading Content</p>
                    <p>{currentTextState.error}</p>
                  </div>
                </div>
              ) : filteredLines.length === 0 ? (
                <div className="flex h-full min-h-50 items-center justify-center text-text-muted italic">
                  {searchTerm
                    ? `No matching lines found for "${searchTerm}"`
                    : 'Log content is empty.'}
                </div>
              ) : (
                <div className="table w-full min-w-full border-collapse">
                  {filteredLines.map(({ originalLineNum, text }) => {
                    const currentLanguage =
                      activeItem.language ||
                      detectLanguage(
                        activeItem.downloadFileName || activeItem.title,
                        activeItem.contentType
                      );

                    return (
                      <div
                        key={`text-line-${originalLineNum}`}
                        className="table-row transition-colors hover:bg-surface-200 dark:hover:bg-surface-200/50"
                      >
                        <span className="table-cell w-12 border-r border-border-default/60 pr-4 text-right font-mono text-[11px] font-medium text-text-muted select-none dark:border-slate-800 dark:text-slate-500">
                          {originalLineNum}
                        </span>
                        <span
                          className="table-cell pl-4 break-all whitespace-pre-wrap"
                          /* eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml */
                          dangerouslySetInnerHTML={{
                            __html: highlightSyntaxLine(text, currentLanguage),
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* VIEWPORT 2: IMAGE VIEWPORT WITH ZOOM CONTROLS */}
        {activeItem.type === 'image' && (
          <div
            className="relative flex h-full items-center justify-center overflow-auto rounded-md border border-border-default bg-slate-950/80 p-4 dark:border-border-subtle"
            onWheel={(e) => {
              e.preventDefault();
              if (e.deltaY < 0) {
                setZoomLevel((prev) => Math.min(4, Math.round((prev + 0.25) * 100) / 100));
              } else {
                setZoomLevel((prev) => Math.max(0.25, Math.round((prev - 0.25) * 100) / 100));
              }
            }}
          >
            {/* Zoom Controls Overlay */}
            {!(!activeItem.url || activeItem.url === '#' || mediaErrors[activeItem.id]) && (
              <div className="absolute right-4 bottom-4 z-10 flex items-center gap-1 rounded-lg border border-white/10 bg-black/75 p-1 text-white shadow-lg backdrop-blur-xs">
                <button
                  type="button"
                  onClick={() =>
                    setZoomLevel((prev) => Math.max(0.25, Math.round((prev - 0.25) * 100) / 100))
                  }
                  disabled={zoomLevel <= 0.25}
                  className="cursor-pointer rounded p-1 transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-30"
                  title="Zoom Out (-)"
                >
                  <svg
                    className="size-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M20 12H4" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel(1)}
                  className="cursor-pointer rounded px-2 py-0.5 font-mono text-xs font-semibold transition-colors hover:bg-white/20"
                  title="Reset Zoom (100%)"
                >
                  {Math.round(zoomLevel * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setZoomLevel((prev) => Math.min(4, Math.round((prev + 0.25) * 100) / 100))
                  }
                  disabled={zoomLevel >= 4}
                  className="cursor-pointer rounded p-1 transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-30"
                  title="Zoom In (+)"
                >
                  <svg
                    className="size-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                  </svg>
                </button>
              </div>
            )}

            {/* Scaled Image */}
            <div className="flex size-full items-center justify-center overflow-auto">
              {!activeItem.url || activeItem.url === '#' || mediaErrors[activeItem.id] ? (
                renderMediaErrorFallback('image')
              ) : (
                <img
                  src={activeItem.url}
                  alt={activeItem.title}
                  onError={() => setMediaErrors((prev) => ({ ...prev, [activeItem.id]: true }))}
                  style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'center center' }}
                  className="max-h-[72vh] max-w-full rounded object-contain shadow-2xl transition-transform duration-150 ease-out"
                />
              )}
            </div>
          </div>
        )}

        {/* VIEWPORT 3: VIDEO VIEWPORT */}
        {activeItem.type === 'video' && (
          <div className="flex h-full items-center justify-center rounded-md border border-border-default bg-slate-950 p-4 dark:border-border-subtle">
            {!activeItem.url || activeItem.url === '#' || mediaErrors[activeItem.id] ? (
              renderMediaErrorFallback('video')
            ) : (
              <video
                controls
                autoPlay
                src={activeItem.url}
                onError={() => setMediaErrors((prev) => ({ ...prev, [activeItem.id]: true }))}
                className="max-h-[72vh] w-auto rounded object-contain shadow-2xl"
              >
                Your browser does not support video playback.
              </video>
            )}
          </div>
        )}

        {/* VIEWPORT 4: BINARY / UNKNOWN FILE FALLBACK VIEWPORT */}
        {activeItem.type === 'binary' && (
          <div className="flex h-full flex-col items-center justify-center rounded-md border border-border-default bg-surface-100 p-8 text-center dark:border-border-subtle dark:bg-surface-950">
            <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-accent-blue/10 text-accent-blue shadow-inner">
              {(activeItem.attachment && isArchiveAttachment(activeItem.attachment)) ||
              (activeItem.contentType &&
                /(zip|tar|gzip|x-tar|x-gzip|x-7z-compressed|x-rar-compressed|x-bzip2|vnd\.rar)/i.test(
                  activeItem.contentType
                )) ||
              /\.(zip|tar(\.gz|\.bz2|\.xz)?|tgz|gz|7z|rar|bz2|xz)$/i.test(
                activeItem.downloadFileName || activeItem.title
              ) ? (
                <svg
                  className="size-8"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z"
                  />
                </svg>
              ) : (
                <svg
                  className="size-8"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                  />
                </svg>
              )}
            </div>
            <h3 className="mb-1 max-w-md truncate text-base font-bold text-text-ink dark:text-text-on-primary">
              {activeItem.title}
            </h3>
            {activeItem.contentType && (
              <span className="mb-4 rounded-full bg-surface-200 px-3 py-1 font-mono text-xs font-medium text-text-body-mid dark:bg-surface-200/50">
                {activeItem.contentType}
              </span>
            )}
            <p className="mb-6 max-w-md text-xs leading-relaxed text-text-body-mid dark:text-text-muted">
              This file type cannot be previewed directly in the browser. You can download the file
              to inspect it with an external application.
            </p>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-accent-blue px-5 py-2 text-xs font-semibold text-text-on-primary shadow-md transition-colors hover:bg-accent-blue/90 dark:text-surface-950"
            >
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
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
              </svg>
              Download
            </button>
          </div>
        )}
      </div>
    </BaseModal>
  );
}
