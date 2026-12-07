import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadCsv, escapeCsvCell, exportToCsvString, type CsvColumn } from '../src/exportToCsv';

describe('exportToCsv', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('escapeCsvCell', () => {
    it('returns empty string for null or undefined', () => {
      expect(escapeCsvCell(null)).toBe('');
      expect(escapeCsvCell(undefined)).toBe('');
    });

    it('returns plain string for simple values', () => {
      expect(escapeCsvCell('hello')).toBe('hello');
      expect(escapeCsvCell(42)).toBe('42');
      expect(escapeCsvCell(true)).toBe('true');
    });

    it('wraps values containing commas, quotes, or newlines in double quotes', () => {
      expect(escapeCsvCell('a,b')).toBe('"a,b"');
      expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
      expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
      expect(escapeCsvCell('line1\rline2')).toBe('"line1\rline2"');
    });
  });

  describe('exportToCsvString', () => {
    it('formats header and body rows with CRLF line endings', () => {
      interface Row {
        name: string;
        count: number;
      }
      const columns: CsvColumn<Row>[] = [
        { header: 'Test Name', getValue: (r) => r.name },
        { header: 'Count', getValue: (r) => r.count },
        { header: 'Row #', getValue: (_r, idx) => idx + 1 },
      ];
      const csv = exportToCsvString(
        [
          { name: 'auth, login', count: 3 },
          { name: 'checkout', count: 1 },
        ],
        columns
      );
      expect(csv).toBe('Test Name,Count,Row #\r\n"auth, login",3,1\r\ncheckout,1,2');
    });
  });

  describe('downloadCsv', () => {
    const columns: CsvColumn<{ id: number }>[] = [{ header: 'ID', getValue: (r) => r.id }];

    it('does nothing when data is empty', async () => {
      const createElementSpy = vi.fn();
      vi.stubGlobal('document', { createElement: createElementSpy });
      await downloadCsv('empty', [], columns);
      expect(createElementSpy).not.toHaveBeenCalled();
    });

    it('uses showSaveFilePicker when available', async () => {
      const write = vi.fn().mockResolvedValue(undefined);
      const close = vi.fn().mockResolvedValue(undefined);
      const showSaveFilePicker = vi.fn().mockResolvedValue({
        createWritable: vi.fn().mockResolvedValue({ write, close }),
      });
      vi.stubGlobal('window', { showSaveFilePicker });

      await downloadCsv('report', [{ id: 1 }], columns);

      expect(showSaveFilePicker).toHaveBeenCalledWith(
        expect.objectContaining({ suggestedName: 'report.csv' })
      );
      expect(write).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
    });

    it('aborts gracefully when user cancels showSaveFilePicker', async () => {
      const abortErr = new Error('User aborted');
      abortErr.name = 'AbortError';
      const showSaveFilePicker = vi.fn().mockRejectedValue(abortErr);
      const createElement = vi.fn();
      vi.stubGlobal('window', { showSaveFilePicker });
      vi.stubGlobal('document', { createElement });

      await downloadCsv('report.csv', [{ id: 1 }], columns);
      expect(createElement).not.toHaveBeenCalled();
    });

    it('falls back to anchor download when showSaveFilePicker is unavailable or throws non-AbortError', async () => {
      const click = vi.fn();
      const setAttribute = vi.fn();
      const link = { href: '', setAttribute, click };
      const appendChild = vi.fn();
      const removeChild = vi.fn();

      vi.stubGlobal('window', {
        showSaveFilePicker: vi.fn().mockRejectedValue(new Error('Permission denied')),
      });
      vi.stubGlobal('document', {
        createElement: vi.fn().mockReturnValue(link),
        body: { appendChild, removeChild },
      });
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
      const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

      await downloadCsv('report', [{ id: 1 }], columns);

      expect(setAttribute).toHaveBeenCalledWith('download', 'report.csv');
      expect(appendChild).toHaveBeenCalledWith(link);
      expect(click).toHaveBeenCalledTimes(1);
      expect(removeChild).toHaveBeenCalledWith(link);
      expect(revokeSpy).toHaveBeenCalledWith('blob:mock-url');
    });
  });
});
