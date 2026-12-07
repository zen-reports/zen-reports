import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HistoryData } from '@zen-reports/zen-core';

import HistorySection from '../src/components/history/HistorySection';

const mockHistory: HistoryData = {
  generated_at: '2026-01-01T10:00:00.000Z',
  runs: [
    {
      run_id: 'run-1',
      started_at: '2026-01-01T10:00:00.000Z',
      pass_rate: 90,
    } as unknown as HistoryData['runs'][number],
  ],
  flaky: [],
  regressions: [],
  slowest: [],
};

describe('HistorySection', () => {
  it('renders offline notice when history is null', () => {
    render(<HistorySection history={null} />);

    expect(screen.getByText(/standalone offline report/i)).toBeInTheDocument();
  });

  it('renders history disabled banner when isHistoryDisabled is true', () => {
    render(<HistorySection history={null} isHistoryDisabled />);

    expect(screen.getByText(/History tracking is turned off/i)).toBeInTheDocument();
  });

  it('renders execution run history heading and runs table when history is provided', () => {
    render(<HistorySection history={mockHistory} selectedRunId="run-1" />);

    expect(screen.getByRole('heading', { name: 'Execution Run History' })).toBeInTheDocument();

    const learnMoreButtons = screen.getAllByRole('button', { name: /Learn more/i });
    fireEvent.click(learnMoreButtons[0]);
    expect(screen.getByTitle('Close modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Close modal'));
  });
});
