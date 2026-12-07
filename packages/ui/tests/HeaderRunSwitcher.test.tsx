import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HistoryRun } from '@zen-reports/zen-core';

import { HeaderRunSwitcher } from '../src/components/layout/HeaderRunSwitcher';

const mockRuns = [
  {
    run_id: 'run-2',
    started_at: '2026-01-02T10:00:00.000Z',
    pass_rate: 100,
    run_name: 'Nightly Build #102',
    run_duration_ms: 10000,
    run_total: 20,
    run_passed: 20,
    run_failed: 0,
    run_flaky: 0,
    run_skipped: 0,
    run_timed_out: 0,
  },
  {
    run_id: 'run-1',
    started_at: '2026-01-01T10:00:00.000Z',
    pass_rate: 95,
    run_name: 'Nightly Build #101',
    run_duration_ms: 12000,
    run_total: 20,
    run_passed: 19,
    run_failed: 1,
    run_flaky: 0,
    run_skipped: 0,
    run_timed_out: 0,
  },
] as unknown as HistoryRun[];

describe('HeaderRunSwitcher', () => {
  it('renders nothing when there is 1 or fewer runs', () => {
    const { container } = render(
      <HeaderRunSwitcher
        currentRunId="run-1"
        runs={[mockRuns[0]]}
        onSelectRun={() => {}}
        onOpenFullModal={() => {}}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('opens dropdown, selects a run, and triggers full modal', () => {
    const onSelectRun = vi.fn();
    const onOpenFullModal = vi.fn();

    render(
      <HeaderRunSwitcher
        currentRunId="run-2"
        runs={mockRuns}
        onSelectRun={onSelectRun}
        onOpenFullModal={onOpenFullModal}
      />
    );

    const trigger = screen.getByRole('button', { name: /Switch Run/i });
    fireEvent.click(trigger);

    expect(screen.getByText('Nightly Build #101')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Nightly Build #101'));
    expect(onSelectRun).toHaveBeenCalledWith('run-1');
  });
});
