import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HistoryFileSection } from '@/components/history/HistoryFileSection';
import type { HistoryFileRow } from '@zen-reports/zen-core/browser';

describe('HistoryFileSection', () => {
  it('aggregates file rows by file name across runs including all outcome counts', () => {
    const rawFiles: HistoryFileRow[] = [
      {
        run_id: 'run-1',
        started_at: '2026-12-01T10:00:00.000Z',
        file: 'tests/auth.spec.ts',
        project: 'chromium',
        total: 10,
        passed: 4,
        flaky: 1,
        failed: 2,
        timed_out: 1,
        interrupted: 1,
        skipped: 1,
      },
      {
        run_id: 'run-2',
        started_at: '2026-12-02T10:00:00.000Z',
        file: 'tests/auth.spec.ts',
        project: 'chromium',
        total: 10,
        passed: 8,
        flaky: 1,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 1,
      },
    ];

    render(
      <HistoryFileSection
        rawFiles={rawFiles}
        availableTimestamps={['2026-12-01T10:00:00.000Z', '2026-12-02T10:00:00.000Z']}
        onOpenGuide={vi.fn()}
      />
    );

    expect(screen.getByText('tests/auth.spec.ts')).toBeInTheDocument();
    // 2 runs, 20 total, 12 passed + 2 flaky = 14 => 70% pass rate; 2 failed, 1 timed_out, 1 interrupted, 2 skipped
    expect(screen.getByText('70%')).toBeInTheDocument();
    expect(screen.getByText('20')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('filters rows by date range using started_at', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00.000Z'));
    try {
      const rawFiles: HistoryFileRow[] = [
        {
          run_id: 'run-old',
          started_at: '2026-11-01T10:00:00.000Z',
          file: 'tests/old.spec.ts',
          project: 'chromium',
          total: 2,
          passed: 2,
          flaky: 0,
          failed: 0,
          timed_out: 0,
          interrupted: 0,
          skipped: 0,
        },
        {
          run_id: 'run-recent',
          started_at: '2026-12-09T10:00:00.000Z',
          file: 'tests/recent.spec.ts',
          project: 'chromium',
          total: 3,
          passed: 3,
          flaky: 0,
          failed: 0,
          timed_out: 0,
          interrupted: 0,
          skipped: 0,
        },
      ];

      render(
        <HistoryFileSection
          rawFiles={rawFiles}
          availableTimestamps={['2026-11-01T10:00:00.000Z', '2026-12-09T10:00:00.000Z']}
          onOpenGuide={vi.fn()}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Last 7 Days/i }));

      expect(screen.getByText('tests/recent.spec.ts')).toBeInTheDocument();
      expect(screen.queryByText('tests/old.spec.ts')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('filters rows by file name search', () => {
    const rawFiles: HistoryFileRow[] = [
      {
        run_id: 'run-1',
        started_at: '2026-12-01T10:00:00.000Z',
        file: 'tests/login.spec.ts',
        project: 'chromium',
        total: 2,
        passed: 2,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
      {
        run_id: 'run-1',
        started_at: '2026-12-01T10:00:00.000Z',
        file: 'tests/profile.spec.ts',
        project: 'chromium',
        total: 3,
        passed: 3,
        flaky: 0,
        failed: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
    ];

    render(
      <HistoryFileSection
        rawFiles={rawFiles}
        availableTimestamps={['2026-12-01T10:00:00.000Z']}
        onOpenGuide={vi.fn()}
      />
    );

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: 'login' } });

    expect(screen.getByText('tests/login.spec.ts')).toBeInTheDocument();
    expect(screen.queryByText('tests/profile.spec.ts')).not.toBeInTheDocument();
  });
});
