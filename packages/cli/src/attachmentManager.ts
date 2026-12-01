import * as fs from 'fs';
import * as path from 'path';
import type { TestCase as TestCaseModel } from '@zen-reports/zen-core';

/**
 * Raw attachment as delivered by a test runner (Playwright, Vitest, or a
 * future runner) before normalization into the Zen Reports `Attachment` model.
 */
export interface RawAttachment {
  /** Display name of the attachment (used for extension resolution). */
  name: string;
  /** MIME content type of the attachment. */
  contentType?: string;
  /** Local file path or external HTTP(S) URL of the attachment. */
  path?: string;
  /** Inline content: raw bytes (Buffer/Uint8Array) or encoded string. */
  body?: string | Buffer | Uint8Array;
  /**
   * How a string `body` is encoded. Defaults to 'base64'; 'utf-8' when the
   * runner delivers plain text. Byte bodies are always raw.
   */
  bodyEncoding?: 'base64' | 'utf-8';
}

/**
 * Resolves a file extension based on content type and attachment name.
 *
 * @param contentType - MIME content type.
 * @param name - Original attachment name.
 * @param isText - Whether the file is detected as text.
 * @returns File extension starting with dot.
 */
export function resolveAttachmentExtension(
  contentType?: string,
  name?: string,
  isText: boolean = false
): string {
  const nameExt = name ? path.extname(name) : '';
  if (nameExt && nameExt.length > 1) {
    return nameExt;
  }

  if (contentType === 'image/png') return '.png';
  if (contentType === 'image/jpeg') return '.jpg';
  if (contentType === 'image/webp') return '.webp';
  if (contentType === 'image/svg+xml') return '.svg';
  if (contentType === 'video/webm') return '.webm';
  if (contentType === 'video/mp4') return '.mp4';
  if (contentType === 'application/zip') return '.zip';
  if (contentType === 'application/json' || name?.endsWith('.json')) return '.json';
  if (contentType === 'text/html' || name?.endsWith('.html')) return '.html';
  if (contentType === 'text/markdown' || name?.endsWith('.md')) return '.md';
  if (contentType === 'text/javascript' || contentType === 'application/javascript') return '.js';
  if (contentType === 'text/plain' || isText) return '.txt';

  return '.bin';
}

/**
 * Decodes an inline attachment body into raw bytes.
 *
 * @param body - Inline body (Buffer, Uint8Array, or encoded string), or undefined.
 * @param bodyEncoding - Encoding of a string body ('base64' by default, 'utf-8' for raw text).
 * @returns Raw bytes, or null when no inline body is present.
 */
function toAttachmentBytes(
  body: RawAttachment['body'],
  bodyEncoding: RawAttachment['bodyEncoding']
): Buffer | null {
  if (body == null) return null;
  if (Buffer.isBuffer(body)) return body;
  if (typeof body === 'string') {
    return (bodyEncoding ?? 'base64') === 'base64'
      ? Buffer.from(body, 'base64')
      : Buffer.from(body, 'utf-8');
  }
  return Buffer.from(body);
}

/**
 * Copies test attachments into the report's `./attachments` directory and
 * formats them into Zen Reports `Attachment` models.
 *
 * Shared by the Playwright and Vitest reporters (and future runners) so
 * attachment handling stays consistent across all reporters. Path-based
 * attachments are copied into the report directory (referenced relatively so
 * archived reports stay self-contained); inline bodies are written to disk and
 * embedded (utf-8 for text, base64 for binary) so `file://` previews work
 * offline.
 *
 * @param testId - Stable test/case identifier used to namespace file names.
 * @param rawAttachments - Raw runner attachments to process.
 * @param outputDirName - Relative or absolute report output directory name.
 * @returns Formatted list of attachments, or undefined if empty.
 */
export function processAttachments(
  testId: string,
  rawAttachments: readonly RawAttachment[],
  outputDirName: string
): TestCaseModel['attachments'] {
  if (!rawAttachments || rawAttachments.length === 0) return undefined;

  const cwd = process.cwd();
  const normalizedCwd = cwd.endsWith('/') ? cwd.slice(0, -1) : cwd;
  const outputDir = path.resolve(normalizedCwd, outputDirName);
  const attachmentsDir = path.join(outputDir, 'attachments');
  const safeTestId = testId.replace(/[^a-zA-Z0-9_-]/g, '_');

  const result = rawAttachments.map((att, attIdx) => {
    let finalPath: string | null = att.path || null;

    const isText =
      att.contentType?.startsWith('text/') ||
      /\.(txt|log|json|csv|html|xml|md|yaml|yml|js|ts|jsx|tsx|css)$/i.test(
        att.name || att.path || ''
      );

    const bytes = toAttachmentBytes(att.body, att.bodyEncoding);

    if (att.path && fs.existsSync(att.path)) {
      try {
        const safeName = path.basename(att.path).replace(/[^a-zA-Z0-9._-]/g, '_');
        const targetFilename = `${safeTestId}_att${attIdx}_${safeName}`;
        const targetPath = path.join(attachmentsDir, targetFilename);
        fs.mkdirSync(attachmentsDir, { recursive: true });
        fs.copyFileSync(att.path, targetPath);
        finalPath = `./attachments/${targetFilename}`;
      } catch (e) {
        console.error(`Failed to copy attachment file from ${att.path}:`, e);
      }
    } else if (bytes) {
      try {
        const ext = resolveAttachmentExtension(att.contentType, att.name, isText);
        const targetFilename = `${safeTestId}_att${attIdx}${ext}`;
        const targetPath = path.join(attachmentsDir, targetFilename);

        fs.mkdirSync(attachmentsDir, { recursive: true });
        fs.writeFileSync(targetPath, bytes);
        finalPath = `./attachments/${targetFilename}`;
      } catch (e) {
        console.error('Failed to write in-memory attachment to disk:', e);
      }
    }

    let bodyContent: string | null = null;
    if (bytes) {
      bodyContent = isText ? bytes.toString('utf8') : bytes.toString('base64');
    } else if (isText && att.path && fs.existsSync(att.path)) {
      try {
        // Embed text attachment content in body so file:// previews work offline & without CORS blocks
        bodyContent = fs.readFileSync(att.path, 'utf8');
      } catch (e) {
        console.error(`Failed to read text attachment file from ${att.path}:`, e);
      }
    }

    return {
      name: att.name,
      contentType: att.contentType ?? 'application/octet-stream',
      path: finalPath,
      body: bodyContent,
    };
  });

  return result.length > 0 ? result : undefined;
}
