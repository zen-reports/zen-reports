/**
 * Unit tests for the shared attachment manager in zen-runtime.
 *
 * Covers the runner-agnostic normalization used by the Playwright and
 * Vitest reporters: file copying into `./attachments`, extension
 * resolution, inline body encoding (base64/utf-8), and path preservation.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, expect, test } from 'vitest';
import { processAttachments } from '../src/attachmentManager';

const tempDirs: string[] = [];

/**
 * Creates a unique temporary report directory, registered for cleanup.
 * @returns Absolute path of the newly created directory.
 */
function mktemp(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zen-att-mgr-'));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test.describe('processAttachments (shared manager)', () => {
  test('returns undefined for an empty attachment list', () => {
    // The empty list short-circuits before touching outputDir, so no temp dir is required.
    expect(processAttachments('t-1', [], 'unused')).toBeUndefined();
  });

  test('writes text bytes verbatim and resolves the extension from the name', () => {
    const dir = mktemp();
    const result = processAttachments(
      't-1',
      [{ name: 'note.txt', contentType: 'text/plain', body: Buffer.from('hello text') }],
      dir
    );
    expect(result).toHaveLength(1);
    const att = result?.[0];
    expect(att?.name).toBe('note.txt');
    expect(att?.contentType).toBe('text/plain');
    expect(att?.path).toBe('./attachments/t-1_att0.txt');
    expect(att?.body).toBe('hello text');
    expect(readFileSync(path.join(dir, 'attachments', 't-1_att0.txt'), 'utf8')).toBe('hello text');
  });

  test('base64-encodes binary bytes and resolves the extension from the content type', () => {
    const dir = mktemp();
    const body = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const result = processAttachments(
      't-1',
      [{ name: 'shot', contentType: 'image/png', body }],
      dir
    );
    expect(result).toHaveLength(1);
    const att = result?.[0];
    // no extension in the name, so it comes from the content type
    expect(att?.path).toBe('./attachments/t-1_att0.png');
    expect(att?.body).toBe(body.toString('base64'));
    expect(readFileSync(path.join(dir, 'attachments', 't-1_att0.png'))).toEqual(body);
  });

  test('sanitizes the test id and keeps the archive extension for zips', () => {
    const dir = mktemp();
    const result = processAttachments(
      'case 1',
      [{ name: 'archive', contentType: 'application/zip', body: Buffer.from('zip-bytes') }],
      dir
    );
    const att = result?.[0];
    expect(att?.path).toBe('./attachments/case_1_att0.zip');
    expect(att?.body).toBe(Buffer.from('zip-bytes').toString('base64'));
    expect(existsSync(path.join(dir, 'attachments', 'case_1_att0.zip'))).toBe(true);
  });

  test('keeps the extension on unknown binary files with no content type', () => {
    const dir = mktemp();
    const result = processAttachments(
      't-1',
      [
        {
          name: 'data.bin',
          contentType: 'application/octet-stream',
          body: Buffer.from([1, 2, 3]),
        },
      ],
      dir
    );
    const att = result?.[0];
    expect(att?.path).toBe('./attachments/t-1_att0.bin');
    expect(att?.body).toBe(Buffer.from([1, 2, 3]).toString('base64'));
  });

  test('copies path-based attachments into ./attachments and embeds text content', () => {
    const dir = mktemp();
    const srcDir = path.join(dir, 'source');
    mkdirSync(srcDir, { recursive: true });
    const src = path.join(srcDir, 'run.log');
    writeFileSync(src, 'log line\n');

    const result = processAttachments(
      't-1',
      [{ name: 'run.log', contentType: 'text/plain', path: src }],
      dir
    );
    const att = result?.[0];
    // the destination filename is derived from the source basename
    expect(att?.path).toBe('./attachments/t-1_att0_run.log');
    expect(att?.body).toBe('log line\n');
    expect(readFileSync(path.join(dir, 'attachments', 't-1_att0_run.log'), 'utf8')).toBe(
      'log line\n'
    );
  });

  test('decodes base64 string bodies by default', () => {
    const dir = mktemp();
    const text = 'base64 body text';
    const encoded = Buffer.from(text, 'utf8').toString('base64');
    const result = processAttachments(
      't-1',
      [{ name: 'note.txt', contentType: 'text/plain', body: encoded }],
      dir
    );
    const att = result?.[0];
    expect(att?.path).toBe('./attachments/t-1_att0.txt');
    expect(att?.body).toBe(text);
    expect(readFileSync(path.join(dir, 'attachments', 't-1_att0.txt'), 'utf8')).toBe(text);
  });

  test('treats string bodies as utf-8 when bodyEncoding is set', () => {
    const dir = mktemp();
    const result = processAttachments(
      't-1',
      [
        {
          name: 'note.txt',
          contentType: 'text/plain',
          body: 'raw utf-8 text',
          bodyEncoding: 'utf-8',
        },
      ],
      dir
    );
    const att = result?.[0];
    expect(att?.body).toBe('raw utf-8 text');
    expect(readFileSync(path.join(dir, 'attachments', 't-1_att0.txt'), 'utf8')).toBe(
      'raw utf-8 text'
    );
  });

  test('accepts Uint8Array bodies as raw bytes', () => {
    const dir = mktemp();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const result = processAttachments(
      't-1',
      [{ name: 'shot.png', contentType: 'image/png', body: bytes }],
      dir
    );
    const att = result?.[0];
    expect(att?.path).toBe('./attachments/t-1_att0.png');
    expect(att?.body).toBe(Buffer.from(bytes).toString('base64'));
    expect(readFileSync(path.join(dir, 'attachments', 't-1_att0.png'))).toEqual(Buffer.from(bytes));
  });

  test('preserves external http(s) paths when no inline body is present', () => {
    const dir = mktemp();
    const result = processAttachments(
      't-1',
      [
        {
          name: 'screenshot.png',
          contentType: 'image/png',
          path: 'https://example.com/shot.png',
        },
      ],
      dir
    );
    const att = result?.[0];
    // external URL is kept as the reference; no file is copied locally
    expect(att?.path).toBe('https://example.com/shot.png');
    expect(att?.body).toBeNull();
  });

  test('writes inline bodies locally, overriding the URL, so the report works offline', () => {
    const dir = mktemp();
    const encoded = Buffer.from('img-bytes', 'utf8').toString('base64');
    const result = processAttachments(
      't-1',
      [
        {
          name: 'screenshot.png',
          contentType: 'image/png',
          path: 'https://example.com/shot.png',
          body: encoded,
        },
      ],
      dir
    );
    const att = result?.[0];
    // the inline body is materialized locally and the path points at the copy
    expect(att?.path).toBe('./attachments/t-1_att0.png');
    expect(att?.body).toBe(encoded);
    expect(readFileSync(path.join(dir, 'attachments', 't-1_att0.png'))).toEqual(
      Buffer.from('img-bytes', 'utf8')
    );
  });
});
