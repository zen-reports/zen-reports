import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  buildLocalHistoryConfig,
  buildRemoteHistoryConfig,
  formatMaxAttachmentSizeMib,
  ModifiedDot,
  parseNumberOrDefault,
  parsePositiveNumberOrDefault,
  escapeSnippetString,
} from '@/components/layout/configGeneratorHelpers';

describe('configGeneratorHelpers', () => {
  describe('parseNumberOrDefault', () => {
    it('parses valid numeric strings and falls back for empty or invalid input', () => {
      expect(parseNumberOrDefault('42', 10)).toBe(42);
      expect(parseNumberOrDefault('0', 10)).toBe(0);
      expect(parseNumberOrDefault('', 10)).toBe(10);
      expect(parseNumberOrDefault('abc', 10)).toBe(10);
    });
  });

  describe('parsePositiveNumberOrDefault', () => {
    it('parses positive finite numbers and falls back for zero, negative, non-finite, or empty input', () => {
      expect(parsePositiveNumberOrDefault('42', 10)).toBe(42);
      expect(parsePositiveNumberOrDefault('0', 10)).toBe(10);
      expect(parsePositiveNumberOrDefault('-1', 10)).toBe(10);
      expect(parsePositiveNumberOrDefault('Infinity', 10)).toBe(10);
      expect(parsePositiveNumberOrDefault('', 10)).toBe(10);
      expect(parsePositiveNumberOrDefault('abc', 10)).toBe(10);
    });
  });

  describe('buildLocalHistoryConfig', () => {
    it('returns default local history config with hasCustom false', () => {
      expect(buildLocalHistoryConfig('', '', '')).toEqual({
        hasCustom: false,
        mode: 'local',
        projectId: '',
        dbFilename: 'history.db',
        maxRuns: 1000,
        windowSize: 50,
      });
    });

    it('flags hasCustom true when any field deviates from defaults', () => {
      expect(buildLocalHistoryConfig('custom.db', '50', '1000').hasCustom).toBe(true);
      expect(buildLocalHistoryConfig('history.db', '25', '1000').hasCustom).toBe(true);
      expect(buildLocalHistoryConfig('history.db', '50', '500').hasCustom).toBe(true);
      expect(buildLocalHistoryConfig('history.db', '50', '1000', '  my-proj  ')).toEqual({
        hasCustom: true,
        mode: 'local',
        projectId: 'my-proj',
        dbFilename: 'history.db',
        maxRuns: 1000,
        windowSize: 50,
      });
    });
  });

  describe('buildRemoteHistoryConfig', () => {
    const baseInput = {
      projectId: '',
      runId: '',
      fallbackToLocal: true,
      timeoutMs: '',
      uploadTimeoutMs: '',
      maxAttachmentSizeMib: '',
    };

    it('resolves defaults and suppresses emit flags when every field is empty', () => {
      const result = buildRemoteHistoryConfig(baseInput);
      expect(result.timeoutMs).toBe(10000);
      expect(result.uploadTimeoutMs).toBe(300000);
      expect(result.maxAttachmentSizeBytes).toBe(200 * 1024 * 1024);
      expect(result.emitRunId).toBe(false);
      expect(result.emitFallbackToLocal).toBe(false);
      expect(result.emitTimeoutMs).toBe(false);
      expect(result.emitUploadTimeoutMs).toBe(false);
      expect(result.emitMaxAttachmentSizeBytes).toBe(false);
    });

    it('converts MiB to bytes and flags every changed field', () => {
      const result = buildRemoteHistoryConfig({
        ...baseInput,
        projectId: 'frontend-e2e',
        runId: 'run-123',
        fallbackToLocal: false,
        timeoutMs: '15000',
        uploadTimeoutMs: '600000',
        maxAttachmentSizeMib: '50',
      });
      expect(result.projectId).toBe('frontend-e2e');
      expect(result.runId).toBe('run-123');
      expect(result.maxAttachmentSizeBytes).toBe(50 * 1024 * 1024);
      expect(result.emitRunId).toBe(true);
      expect(result.emitFallbackToLocal).toBe(true);
      expect(result.emitTimeoutMs).toBe(true);
      expect(result.emitUploadTimeoutMs).toBe(true);
      expect(result.emitMaxAttachmentSizeBytes).toBe(true);
    });

    it('falls back to defaults for invalid numeric input without flagging changes', () => {
      const result = buildRemoteHistoryConfig({
        ...baseInput,
        timeoutMs: 'abc',
        uploadTimeoutMs: '',
        maxAttachmentSizeMib: 'not-a-number',
      });
      expect(result.timeoutMs).toBe(10000);
      expect(result.uploadTimeoutMs).toBe(300000);
      expect(result.maxAttachmentSizeBytes).toBe(200 * 1024 * 1024);
      expect(result.emitTimeoutMs).toBe(false);
      expect(result.emitUploadTimeoutMs).toBe(false);
      expect(result.emitMaxAttachmentSizeBytes).toBe(false);
    });

    it('treats a blank or whitespace-only run id as not emitted', () => {
      expect(buildRemoteHistoryConfig({ ...baseInput, runId: '   ' }).emitRunId).toBe(false);
      expect(buildRemoteHistoryConfig({ ...baseInput, runId: 'abc' }).emitRunId).toBe(true);
    });

    it('falls back to defaults for zero, negative, and non-finite numeric input', () => {
      const result = buildRemoteHistoryConfig({
        ...baseInput,
        timeoutMs: '0',
        uploadTimeoutMs: '-5',
        maxAttachmentSizeMib: 'Infinity',
      });
      expect(result.timeoutMs).toBe(10000);
      expect(result.uploadTimeoutMs).toBe(300000);
      expect(result.maxAttachmentSizeBytes).toBe(200 * 1024 * 1024);
      expect(result.emitTimeoutMs).toBe(false);
      expect(result.emitUploadTimeoutMs).toBe(false);
      expect(result.emitMaxAttachmentSizeBytes).toBe(false);
    });

    it('trims surrounding whitespace from projectId and runId', () => {
      const result = buildRemoteHistoryConfig({
        ...baseInput,
        projectId: '  frontend-e2e  ',
        runId: '  run-123  ',
      });
      expect(result.projectId).toBe('frontend-e2e');
      expect(result.runId).toBe('run-123');
      expect(result.emitRunId).toBe(true);
    });
  });

  describe('formatMaxAttachmentSizeMib', () => {
    it('formats whole MiB as integers, fractional MiB to 2 decimal places, and tiny values with 2 significant digits', () => {
      expect(formatMaxAttachmentSizeMib(200 * 1024 * 1024)).toBe('200');
      expect(formatMaxAttachmentSizeMib(1.5 * 1024 * 1024)).toBe('1.5');
      expect(formatMaxAttachmentSizeMib(10_000_000)).toBe('9.54');
      expect(formatMaxAttachmentSizeMib(1024)).toBe('0.00098');
    });
  });

  describe('escapeSnippetString', () => {
    it('escapes backslashes, single quotes, and line breaks while leaving plain text untouched', () => {
      expect(escapeSnippetString("it's")).toBe("it\\'s");
      expect(escapeSnippetString('a\\b')).toBe('a\\\\b');
      expect(escapeSnippetString('line\nbreak')).toBe('line\\nbreak');
      expect(escapeSnippetString('carriage\rreturn')).toBe('carriage\\rreturn');
      expect(escapeSnippetString('frontend-e2e')).toBe('frontend-e2e');
    });
  });

  describe('ModifiedDot', () => {
    it('renders the modified indicator dot with title', () => {
      render(<ModifiedDot />);
      expect(screen.getByTitle('Modified from active configuration')).toBeInTheDocument();
    });
  });
});
