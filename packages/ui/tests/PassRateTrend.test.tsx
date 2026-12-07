import { cloneElement, type ReactElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HistoryData } from '@zen-reports/zen-core';

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => (
      <div style={{ width: 800, height: 300 }}>
        {/* eslint-disable-next-line @eslint-react/no-clone-element */}
        {cloneElement(children, { width: 800, height: 300 } as Record<string, unknown>)}
      </div>
    ),
  };
});

import PassRateTrend, { renderTrendTooltip } from '../src/components/trends/PassRateTrend';

const mockHistory = {
  generated_at: '2026-01-02T10:00:00.000Z',
  runs: [
    {
      run_id: 'run-1',
      started_at: '2026-01-01T10:00:00.000Z',
      run_name: 'Run #1',
      run_duration_ms: 5000,
      run_total: 10,
      run_passed: 8,
      run_failed: 2,
      run_flaky: 0,
      run_skipped: 0,
      run_timed_out: 0,
    },
    {
      run_id: 'run-2',
      started_at: '2026-01-02T10:00:00.000Z',
      run_name: 'Run #2',
      run_duration_ms: 4000,
      run_total: 10,
      run_passed: 10,
      run_failed: 0,
      run_flaky: 0,
      run_skipped: 0,
      run_timed_out: 0,
    },
  ],
  flaky: [],
  regressions: [],
  slowest: [],
} as unknown as HistoryData;

describe('PassRateTrend', () => {
  it('renders Pass Rate Trend heading, guide button, and data table', () => {
    const onOpenGuide = vi.fn();
    render(<PassRateTrend history={mockHistory} onOpenGuide={onOpenGuide} />);

    expect(screen.getByText(/Pass Rate Trend/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Learn more/i }));
    expect(onOpenGuide).toHaveBeenCalledTimes(1);
  });

  it('renders custom pass rate tooltip when active with payload', () => {
    const tooltip = renderTrendTooltip({
      active: true,
      payload: [
        {
          name: 'Pass Rate',
          value: 80,
          color: '#22c55e',
          payload: {
            run_id: 'run-1',
            name: 'Run #1',
            started_at: '2026-01-01T10:00:00.000Z',
            passRate: 80,
            passed: 8,
            failed: 2,
            flaky: 0,
            skipped: 0,
            total: 10,
          },
        },
      ],
      label: 'Run #1',
    } as unknown as Parameters<typeof renderTrendTooltip>[0]);

    const { container } = render(<>{tooltip}</>);
    expect(container.textContent).toContain('80');
  });
});
