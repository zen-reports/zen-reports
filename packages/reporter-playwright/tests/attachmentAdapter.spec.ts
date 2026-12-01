import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { processAttachments } from '../src/lib/attachmentManager';
import { mktemp, rm } from './harness';

test.describe('processAttachments (Playwright adapter)', () => {
  test('normalizes string bodies as raw utf-8 text', () => {
    const dir = mktemp();
    try {
      const result = processAttachments(
        't-1',
        [{ name: 'note.txt', contentType: 'text/plain', body: 'raw text' }],
        dir
      );
      const att = result?.[0];
      expect(att?.body).toBe('raw text');
      expect(fs.readFileSync(path.join(dir, 'attachments', 't-1_att0.txt'), 'utf8')).toBe(
        'raw text'
      );
    } finally {
      rm(dir);
    }
  });

  test('base64-encodes raw string bytes for binary content types', () => {
    const dir = mktemp();
    try {
      const result = processAttachments(
        't-1',
        [{ name: 'shot', contentType: 'image/png', body: 'binary-raw' }],
        dir
      );
      const att = result?.[0];
      expect(att?.body).toBe(Buffer.from('binary-raw', 'utf8').toString('base64'));
      expect(fs.readFileSync(path.join(dir, 'attachments', 't-1_att0.png'))).toEqual(
        Buffer.from('binary-raw', 'utf8')
      );
    } finally {
      rm(dir);
    }
  });

  test('passes Buffer bodies through unchanged', () => {
    const dir = mktemp();
    try {
      const body = Buffer.from([1, 2, 3]);
      const result = processAttachments(
        't-1',
        [{ name: 'data.bin', contentType: 'application/octet-stream', body }],
        dir
      );
      const att = result?.[0];
      expect(att?.path).toBe('./attachments/t-1_att0.bin');
      expect(att?.body).toBe(body.toString('base64'));
    } finally {
      rm(dir);
    }
  });
});
