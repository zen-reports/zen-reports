import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { processAttachments } from '../src/lib/attachmentManager';
import { mktemp, rm } from './harness';

test.describe('processAttachments', () => {
  test('returns undefined for an empty attachment list', () => {
    // The empty list short-circuits before touching outputDir, so no temp dir is required.
    expect(processAttachments('t-1', [], 'unused')).toBeUndefined();
  });

  test('writes text bodies verbatim and resolves the extension from the name', () => {
    const dir = mktemp();
    try {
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
      expect(fs.readFileSync(path.join(dir, 'attachments', 't-1_att0.txt'), 'utf8')).toBe(
        'hello text'
      );
    } finally {
      rm(dir);
    }
  });

  test('base64-encodes binary bodies and resolves the extension from the content type', () => {
    const dir = mktemp();
    try {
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
      expect(fs.readFileSync(path.join(dir, 'attachments', 't-1_att0.png'))).toEqual(body);
    } finally {
      rm(dir);
    }
  });

  test('sanitizes the test id and keeps the archive extension for zips', () => {
    const dir = mktemp();
    try {
      const result = processAttachments(
        'case 1',
        [{ name: 'archive', contentType: 'application/zip', body: Buffer.from('zip-bytes') }],
        dir
      );
      const att = result?.[0];
      expect(att?.path).toBe('./attachments/case_1_att0.zip');
      expect(att?.body).toBe(Buffer.from('zip-bytes').toString('base64'));
      expect(fs.existsSync(path.join(dir, 'attachments', 'case_1_att0.zip'))).toBe(true);
    } finally {
      rm(dir);
    }
  });

  test('keeps the extension on unknown binary files with no content type', () => {
    const dir = mktemp();
    try {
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
    } finally {
      rm(dir);
    }
  });

  test('copies path-based attachments into ./attachments and embeds text content', () => {
    const dir = mktemp();
    try {
      const srcDir = path.join(dir, 'source');
      fs.mkdirSync(srcDir, { recursive: true });
      const src = path.join(srcDir, 'run.log');
      fs.writeFileSync(src, 'log line\n');

      const result = processAttachments(
        't-1',
        [{ name: 'run.log', contentType: 'text/plain', path: src }],
        dir
      );
      const att = result?.[0];
      // the destination filename is derived from the source basename
      expect(att?.path).toBe('./attachments/t-1_att0_run.log');
      expect(att?.body).toBe('log line\n');
      expect(fs.readFileSync(path.join(dir, 'attachments', 't-1_att0_run.log'), 'utf8')).toBe(
        'log line\n'
      );
    } finally {
      rm(dir);
    }
  });
});
