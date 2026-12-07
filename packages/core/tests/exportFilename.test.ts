import { describe, expect, it } from 'vitest';
import {
  formatDateSlug,
  formatFilterSlug,
  formatTimeHHMM,
  generateExportFilename,
  slugify,
} from '../src/exportFilename';

describe('exportFilename', () => {
  describe('slugify', () => {
    it('converts text to lowercase kebab-case and strips illegal characters', () => {
      expect(slugify('  Flaky Tests: 2026/04!  ')).toBe('flaky-tests-2026-04');
      expect(slugify('---hello---world---')).toBe('hello-world');
      expect(slugify('///')).toBe('');
    });
  });

  describe('formatDateSlug', () => {
    it('formats valid Date, timestamp, and string inputs as YYYY-MM-DD', () => {
      const date = new Date(2026, 3, 5); // April 5, 2026
      expect(formatDateSlug(date)).toBe('2026-04-05');
      expect(formatDateSlug(date.getTime())).toBe('2026-04-05');
      expect(formatDateSlug('2026-04-05T12:00:00Z')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('returns empty string for invalid date', () => {
      expect(formatDateSlug('not-a-date')).toBe('');
    });
  });

  describe('formatTimeHHMM', () => {
    it('formats hours and minutes with zero-padding', () => {
      const date = new Date(2026, 0, 1, 9, 5);
      expect(formatTimeHHMM(date)).toBe('0905');
      expect(formatTimeHHMM(new Date(2026, 0, 1, 14, 30))).toBe('1430');
    });
  });

  describe('formatFilterSlug', () => {
    it('returns empty string when filters are undefined or empty', () => {
      expect(formatFilterSlug()).toBe('');
      expect(formatFilterSlug({})).toBe('');
    });

    it('formats DD/MM/YYYY range labels', () => {
      expect(
        formatFilterSlug({
          dateRange: { fromTimestamp: null, toTimestamp: null, label: '01/04/2026 to 15/04/2026' },
        })
      ).toBe('2026-04-01-to-2026-04-15');

      expect(
        formatFilterSlug({
          dateRange: { fromTimestamp: null, toTimestamp: null, label: '01/04/2026 - 15/04/2026' },
        })
      ).toBe('2026-04-01-to-2026-04-15');
    });

    it('formats preset dateRange labels', () => {
      expect(
        formatFilterSlug({
          dateRange: { fromTimestamp: null, toTimestamp: null, label: 'Last 30 Days' },
        })
      ).toBe('last-30-days');
    });

    it('formats single-month timestamp ranges as month-year', () => {
      const from = new Date(2026, 9, 1).getTime(); // Oct 1, 2026
      const to = new Date(2026, 9, 31).getTime(); // Oct 31, 2026
      expect(
        formatFilterSlug({
          dateRange: { fromTimestamp: from, toTimestamp: to },
        })
      ).toBe('october-2026');
    });

    it('formats arbitrary timestamp ranges and single-bound ranges', () => {
      const from = new Date(2026, 3, 5).getTime();
      const to = new Date(2026, 3, 20).getTime();
      expect(
        formatFilterSlug({
          dateRange: { fromTimestamp: from, toTimestamp: to },
        })
      ).toBe('2026-04-05-to-2026-04-20');

      expect(
        formatFilterSlug({
          dateRange: { fromTimestamp: from, toTimestamp: null },
        })
      ).toBe('from-2026-04-05');

      expect(
        formatFilterSlug({
          dateRange: { fromTimestamp: null, toTimestamp: to },
        })
      ).toBe('until-2026-04-20');
    });

    it('formats searchTerm and additionalTags', () => {
      expect(
        formatFilterSlug({
          searchTerm: '  Login Timeout Error  ',
          additionalTags: ['status=failed', null, undefined, '  ', 'project=web'],
        })
      ).toBe('search-login-timeout-error_status-failed_project-web');
    });
  });

  describe('generateExportFilename', () => {
    it('generates filename with dataset name, filters, date, and time', () => {
      const exportDate = new Date(2026, 3, 5, 14, 30);
      expect(
        generateExportFilename(
          'Flaky Tests',
          { searchTerm: 'auth', additionalTags: ['failed'] },
          exportDate
        )
      ).toBe('flaky-tests_search-auth_failed_2026-04-05_1430.csv');
    });

    it('falls back to "report" when datasetName converts to empty', () => {
      const exportDate = new Date(2026, 3, 5, 8, 5);
      expect(generateExportFilename('!!!', undefined, exportDate)).toBe(
        'report_2026-04-05_0805.csv'
      );
    });
  });
});
