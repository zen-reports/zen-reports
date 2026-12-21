import { describe, expect, it } from 'vitest';
import type { Attachment } from '@zen-reports/zen-core/browser';
import {
  buildAttemptPreviewItems,
  getAttachmentDisplayName,
  isArchiveAttachment,
  isImageAttachment,
  isTextAttachment,
  isVideoAttachment,
} from '@/components/shared/test-case-detail/previewItems';
import type { AttemptView } from '@/components/shared/test-case-detail/AttemptView';

describe('previewItems', () => {
  describe('attachment type predicates', () => {
    it('detects image attachments by MIME type or extension', () => {
      expect(
        isImageAttachment({ name: 'shot', contentType: 'image/png', path: null, body: null })
      ).toBe(true);
      expect(
        isImageAttachment({ name: 'photo.webp', contentType: '', path: null, body: null })
      ).toBe(true);
      expect(
        isImageAttachment({
          name: 'doc.pdf',
          contentType: 'application/pdf',
          path: null,
          body: null,
        })
      ).toBe(false);
    });

    it('detects video attachments by MIME type or extension', () => {
      expect(
        isVideoAttachment({ name: 'clip', contentType: 'video/webm', path: null, body: null })
      ).toBe(true);
      expect(
        isVideoAttachment({ name: 'recording.mp4', contentType: '', path: null, body: null })
      ).toBe(true);
      expect(
        isVideoAttachment({ name: 'log.txt', contentType: 'text/plain', path: null, body: null })
      ).toBe(false);
    });

    it('detects text attachments by MIME type or extension', () => {
      expect(
        isTextAttachment({ name: 'note', contentType: 'text/plain', path: null, body: null })
      ).toBe(true);
      expect(
        isTextAttachment({ name: 'report.json', contentType: '', path: null, body: null })
      ).toBe(true);
      expect(
        isTextAttachment({
          name: 'archive.zip',
          contentType: 'application/zip',
          path: null,
          body: null,
        })
      ).toBe(false);
    });

    it('detects archive attachments by MIME type or extension', () => {
      expect(
        isArchiveAttachment({
          name: 'trace',
          contentType: 'application/zip',
          path: null,
          body: null,
        })
      ).toBe(true);
      expect(
        isArchiveAttachment({
          name: 'bundle.tar.gz',
          contentType: 'application/octet-stream',
          path: null,
          body: null,
        })
      ).toBe(true);
      expect(
        isArchiveAttachment({
          name: 'raw.bin',
          contentType: 'application/octet-stream',
          path: null,
          body: null,
        })
      ).toBe(false);
    });
  });

  describe('getAttachmentDisplayName', () => {
    it('keeps name when it already has a valid extension', () => {
      expect(
        getAttachmentDisplayName({
          name: 'screenshot.png',
          contentType: 'image/png',
          path: '/tmp/other.jpg',
          body: null,
        })
      ).toBe('screenshot.png');
    });

    it('appends extension from path when name lacks one', () => {
      expect(
        getAttachmentDisplayName({
          name: 'trace',
          contentType: 'application/octet-stream',
          path: '/tmp/trace.zip?token=123#frag',
          body: null,
        })
      ).toBe('trace.zip');
    });

    it('falls back to MIME type extension mapping', () => {
      const cases: Array<[string, string]> = [
        ['application/zip', 'file.zip'],
        ['image/png', 'file.png'],
        ['image/jpeg', 'file.jpg'],
        ['image/webp', 'file.webp'],
        ['image/svg+xml', 'file.svg'],
        ['video/webm', 'file.webm'],
        ['video/mp4', 'file.mp4'],
        ['text/plain', 'file.txt'],
        ['text/markdown', 'file.md'],
        ['application/json', 'file.json'],
        ['text/html', 'file.html'],
      ];
      for (const [contentType, expected] of cases) {
        expect(
          getAttachmentDisplayName({ name: 'file', contentType, path: null, body: null })
        ).toBe(expected);
      }
    });

    it('returns default display name when no extension can be resolved', () => {
      expect(
        getAttachmentDisplayName({
          name: '',
          contentType: 'application/octet-stream',
          path: null,
          body: null,
        })
      ).toBe('Attachment');
    });
  });

  describe('buildAttemptPreviewItems', () => {
    const baseAttempt = {
      stdout: ['out line 1'],
      stderr: ['err line 1'],
    } as unknown as AttemptView;

    it('builds preview items for stdout, stderr, image, video, text, archive, and binary attachments', () => {
      const attachments: Attachment[] = [
        { name: 'shot.png', contentType: 'image/png', path: '/a/shot.png', body: null },
        { name: 'video.webm', contentType: 'video/webm', path: '/a/video.webm', body: null },
        {
          name: 'notes.txt',
          contentType: 'text/plain',
          path: '/a/notes.txt',
          body: 'hello\nworld',
        },
        {
          name: 'trace.zip',
          contentType: 'application/zip',
          path: '/a/trace.zip',
          body: btoa('zip-bytes'),
        },
        {
          name: 'raw.bin',
          contentType: 'application/octet-stream',
          path: '/a/raw.bin',
          body: '!!!not-base64!!!',
        },
      ];

      const items = buildAttemptPreviewItems(baseAttempt, attachments, (att) =>
        att.path ? `https://example.com${att.path}` : null
      );

      expect(items.map((item) => item.subtitle)).toEqual([
        'Log',
        'Error Log',
        'Image',
        'Video',
        'Text',
        'Archive',
        'File',
      ]);
      expect(items[2].type).toBe('image');
      expect(items[3].type).toBe('video');
      expect(items[4].lines).toEqual(['hello', 'world']);
      expect(items[5].type).toBe('binary');
      expect(items[5].lines).toEqual(['zip-bytes']);
      expect(items[6].type).toBe('binary');
      expect(items[6].lines).toEqual(['!!!not-base64!!!']);
    });
  });
});
