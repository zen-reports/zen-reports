import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HistoryFileSection } from '@/components/history/HistoryFileSection';
import type { HistoryFileRow } from '@zen-reports/zen-core/browser';

describe('HistoryFileSection', () => {
  it('aggregates local file rows by file name across runs', () => {
    const rawFiles: HistoryFileRow[] = [
      {
        run_id: 'run-1',
        started_at: '2026-12-01T10:00:00.000Z',
        file: 'tests/auth.spec.ts',
        total: 10,
        passed: 8,
        failed: 2,
        flaky: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
      },
      {
        run_id: 'run-2',
        started_at: '2026-12-02T10:00:00.000Z',
        file: 'tests/auth.spec.ts',
        total: 10,
        passed: 10,
        failed: 0,
        flaky: 0,
        timed_out: 0,
        interrupted: 0,
        skipped: 0,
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
    // 2 runs, 20 total, 18 passed, 2 failed, 90% pass rate
    expect(screen.getByText('90%')).toBeInTheDocument();
  });

  it('maps remote GET /api/v1/history fields (test_count, fail_count, run_count) without started_at', () => {
    const rawFiles: HistoryFileRow[] = [
      {
        file: 'tests/checkout.spec.ts',
        test_count: 10,
        fail_count: 2,
        run_count: 4,
      },
    ];

    render(
      <HistoryFileSection rawFiles={rawFiles} availableTimestamps={[]} onOpenGuide={vi.fn()} />
    );

    expect(screen.getByText('tests/checkout.spec.ts')).toBeInTheDocument();
    // passed = 10 - 2 = 8 => 80% pass rate
    expect(screen.getByText('80%')).toBeInTheDocument();
    // runsCount = 4
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('falls back to 0 when all count fields are undefined', () => {
    const rawFiles: HistoryFileRow[] = [
      {
        file: 'tests/empty.spec.ts',
      },
    ];

    render(
      <HistoryFileSection rawFiles={rawFiles} availableTimestamps={[]} onOpenGuide={vi.fn()} />
    );

    expect(screen.getByText('tests/empty.spec.ts')).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it('filters rows by file name search', () => {
    const rawFiles: HistoryFileRow[] = [
      { file: 'tests/login.spec.ts', total: 2, passed: 2, failed: 0 },
      { file: 'tests/profile.spec.ts', total: 3, passed: 3, failed: 0 },
    ];

    render(
      <HistoryFileSection rawFiles={rawFiles} availableTimestamps={[]} onOpenGuide={vi.fn()} />
    );

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: 'login' } });

    expect(screen.getByText('tests/login.spec.ts')).toBeInTheDocument();
    expect(screen.queryByText('tests/profile.spec.ts')).not.toBeInTheDocument();
  });
});
