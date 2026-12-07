import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HistoryRun } from '@zen-reports/zen-core';

import RunSwitcherModal from '../src/components/shared/RunSwitcherModal';

const mockRuns = [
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
] as unknown as HistoryRun[];

describe('RunSwitcherModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <RunSwitcherModal
        isOpen={false}
        onClose={() => {}}
        runs={mockRuns}
        currentRunId="run-1"
        onSelectRun={() => {}}
      />
    );

    expect(container.firstChild).toBeNull();
  });

  it('renders runs, filters by search, and selects a run', () => {
    const onSelectRun = vi.fn();
    const onClose = vi.fn();

    render(
      <RunSwitcherModal
        isOpen
        onClose={onClose}
        runs={mockRuns}
        currentRunId="run-1"
        onSelectRun={onSelectRun}
      />
    );

    expect(screen.getByText('Nightly Build #101')).toBeInTheDocument();
    expect(screen.getByText('Nightly Build #102')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: '#102' } });

    expect(screen.queryByText('Nightly Build #101')).not.toBeInTheDocument();
    expect(screen.getByText('Nightly Build #102')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Nightly Build #102'));
    expect(onSelectRun).toHaveBeenCalledWith('run-2');
  });

  it('calls onActiveRunSelected when clicking the currently active run and shows empty search state', () => {
    const onActiveRunSelected = vi.fn();
    render(
      <RunSwitcherModal
        isOpen
        onClose={() => {}}
        runs={mockRuns}
        currentRunId="run-1"
        onSelectRun={() => {}}
        onActiveRunSelected={onActiveRunSelected}
      />
    );

    fireEvent.click(screen.getByText('Nightly Build #101'));
    expect(onActiveRunSelected).toHaveBeenCalledWith(mockRuns[0]);

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: 'nonexistent-run-xyz' } });
    expect(screen.getByText(/No runs match/i)).toBeInTheDocument();
  });
});
