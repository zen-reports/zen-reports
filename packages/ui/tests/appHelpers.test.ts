// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatRunFetchError,
  pickLatestRun,
  readUrlFilters,
  shouldStartCollapsed,
} from '@/utils/appHelpers';
import type { HistoryRun } from '@zen-reports/zen-core/browser';

describe('appHelpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('formatRunFetchError', () => {
    it('returns not found message for 404 status', async () => {
      const resp = new Response(null, { status: 404 });
      await expect(formatRunFetchError(resp, 'run-404')).resolves.toBe(
        'Execution run "run-404" not found in history.'
      );
    });

    it('returns error body message or default message for 403 status', async () => {
      const withBody = new Response(JSON.stringify({ error: 'Custom forbidden message' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
      await expect(formatRunFetchError(withBody, 'run-403')).resolves.toBe(
        'Custom forbidden message'
      );

      const withoutBody = new Response('not json', { status: 403 });
      await expect(formatRunFetchError(withoutBody, 'run-403')).resolves.toBe(
        'Access denied (403): Run "run-403" belongs to a different project than the configured API key.'
      );
    });

    it('returns error body message or default message for 400 status', async () => {
      const withBody = new Response(JSON.stringify({ error: 'Bad run id' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
      await expect(formatRunFetchError(withBody, 'run-400')).resolves.toBe('Bad run id');

      const withoutBody = new Response(null, { status: 400 });
      await expect(formatRunFetchError(withoutBody, 'run-400')).resolves.toBe(
        'Invalid request (400) for run "run-400".'
      );
    });

    it('returns generic server status message for 500 status', async () => {
      const resp = new Response(null, { status: 500 });
      await expect(formatRunFetchError(resp, 'run-500')).resolves.toBe(
        'Server returned status 500 for run run-500'
      );
    });
  });

  describe('readUrlFilters', () => {
    it('returns empty strings when protocol is file:', () => {
      vi.stubGlobal('window', {
        location: {
          protocol: 'file:',
          search: '?projectId=proj-1&runId=run-1',
        },
      });
      expect(readUrlFilters()).toEqual({ projectId: '', runId: '' });
    });

    it('reads projectId and runId query parameters on http protocol', () => {
      vi.stubGlobal('window', {
        location: {
          protocol: 'https:',
          search: '?projectId=proj-2&runId=run-2',
        },
      });
      expect(readUrlFilters()).toEqual({ projectId: 'proj-2', runId: 'run-2' });
    });

    it('returns empty strings when query parameters are absent', () => {
      vi.stubGlobal('window', {
        location: {
          protocol: 'https:',
          search: '',
        },
      });
      expect(readUrlFilters()).toEqual({ projectId: '', runId: '' });
    });
  });

  describe('pickLatestRun', () => {
    it('returns undefined for undefined or empty arrays', () => {
      expect(pickLatestRun(undefined)).toBeUndefined();
      expect(pickLatestRun([])).toBeUndefined();
    });

    it('returns the run with the latest started_at timestamp', () => {
      const runs = [
        { run_id: 'r1', started_at: '2026-01-01T10:00:00Z' },
        { run_id: 'r3', started_at: '2026-01-03T10:00:00Z' },
        { run_id: 'r2', started_at: '2026-01-02T10:00:00Z' },
      ] as unknown as HistoryRun[];
      expect(pickLatestRun(runs)?.run_id).toBe('r3');
    });
  });

  describe('shouldStartCollapsed', () => {
    it('returns true when viewport is narrower than lg breakpoint', () => {
      vi.stubGlobal('window', { innerWidth: 800 });
      expect(shouldStartCollapsed()).toBe(true);
    });

    it('returns false when viewport is at or wider than lg breakpoint', () => {
      vi.stubGlobal('window', { innerWidth: 1280 });
      expect(shouldStartCollapsed()).toBe(false);
    });
  });
});
