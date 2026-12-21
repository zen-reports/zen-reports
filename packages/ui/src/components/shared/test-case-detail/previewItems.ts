import type { Attachment } from '@zen-reports/zen-core/browser';
import type { AttemptView } from './AttemptView';
import { detectLanguage } from '@zen-reports/zen-core/browser';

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
