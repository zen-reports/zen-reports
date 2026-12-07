import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HistoryData } from '@zen-reports/zen-core';

import InsightsSection from '../src/components/insights/InsightsSection';

const mockHistory: HistoryData = {
  generated_at: '2026-01-01T10:00:00.000Z',
  runs: [
    {
      run_id: 'run-1',
      started_at: '2026-01-01T10:00:00.000Z',
      pass_rate: 80,
    } as unknown as HistoryData['runs'][number],
  ],
  flaky: [
    {
      title: 'flaky login test',
      suite: 'Auth',
      file: 'auth.spec.ts',
      project: 'chromium',
      total_runs: 5,
      failed_runs: 1,
      passed_runs: 4,
      recovered_by_retry: 1,
    },
  ],
  regressions: [],
  slowest: [],
};

describe('InsightsSection', () => {
  it('renders offline notice when history is null', () => {
    render(<InsightsSection history={null} />);

    expect(screen.getByRole('heading', { name: 'Analytical Insights' })).toBeInTheDocument();
    expect(
      screen.getByText(/Flaky, regression, and slowest test analytics require server mode/i)
    ).toBeInTheDocument();
  });

  it('renders flaky tests table when history is provided', () => {
    render(<InsightsSection history={mockHistory} />);

    expect(screen.getByRole('heading', { name: 'Analytical Insights' })).toBeInTheDocument();
    expect(screen.getByText('flaky login test')).toBeInTheDocument();

    const learnMoreButtons = screen.getAllByRole('button', { name: /Learn more/i });
    fireEvent.click(learnMoreButtons[0]);
    expect(screen.getByTitle('Close modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Close modal'));
  });
});
