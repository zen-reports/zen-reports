import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HistoryRun, RemoteProjectSummary } from '@zen-reports/zen-core';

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

  it('hides the project filter when no projects are provided', () => {
    render(
      <RunSwitcherModal
        isOpen
        onClose={() => {}}
        runs={mockRuns}
        currentRunId="run-1"
        onSelectRun={() => {}}
      />
    );

    expect(screen.queryByRole('group', { name: /filter runs by project/i })).toBeNull();
  });

  it('renders project filters, marks the active one, and reports selections', () => {
    const onSelectProject = vi.fn();
    const projects: RemoteProjectSummary[] = [
      {
        projectId: 'frontend-e2e',
        projectName: 'Frontend',
        runCount: 12,
        lastRunAt: '',
        lastRunStatus: 'passed',
      },
      {
        projectId: 'backend-api',
        projectName: 'Backend',
        runCount: 5,
        lastRunAt: '',
        lastRunStatus: 'failed',
      },
    ];

    render(
      <RunSwitcherModal
        isOpen
        onClose={() => {}}
        runs={mockRuns}
        currentRunId="run-1"
        onSelectRun={() => {}}
        projects={projects}
        selectedProjectId="frontend-e2e"
        onSelectProject={onSelectProject}
      />
    );

    const trigger = screen.getByRole('button', { name: /filter runs by project/i });
    expect(trigger).toHaveTextContent('Frontend');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const listbox = screen.getByRole('listbox', { name: /projects/i });
    const frontend = within(listbox).getByRole('option', { name: /Frontend/i });
    const backend = within(listbox).getByRole('option', { name: /Backend/i });

    expect(frontend).toHaveAttribute('aria-selected', 'true');
    expect(backend).toHaveAttribute('aria-selected', 'false');

    fireEvent.change(screen.getByRole('textbox', { name: /filter projects/i }), {
      target: { value: 'backend-api' },
    });
    expect(within(listbox).queryByRole('option', { name: /Frontend/i })).not.toBeInTheDocument();

    fireEvent.click(within(listbox).getByRole('option', { name: /Backend/i }));
    expect(onSelectProject).toHaveBeenCalledWith('backend-api');
  });

  it('displays project name under Viewing/Switch button without runCount when project_id is present', () => {
    const projects: RemoteProjectSummary[] = [
      {
        projectId: 'frontend-e2e',
        projectName: 'Frontend App',
        runCount: 12,
        lastRunAt: '',
        lastRunStatus: 'passed',
      },
    ];
    const runsWithProject = [
      { ...mockRuns[0], project_id: 'frontend-e2e' },
      { ...mockRuns[1], project_id: 'unknown-project' },
    ] as unknown as HistoryRun[];

    render(
      <RunSwitcherModal
        isOpen
        onClose={() => {}}
        runs={runsWithProject}
        currentRunId="run-1"
        onSelectRun={() => {}}
        projects={projects}
      />
    );

    expect(screen.getByText('Frontend App')).toBeInTheDocument();
    expect(screen.getByText('unknown-project')).toBeInTheDocument();
    expect(screen.queryByText(/12 runs/i)).not.toBeInTheDocument();
  });

  it('closes the open ProjectFilterDropdown on the first Escape and the modal on the second', () => {
    const onClose = vi.fn();
    const projects: RemoteProjectSummary[] = [
      {
        projectId: 'frontend-e2e',
        projectName: 'Frontend',
        runCount: 4,
        lastRunAt: '',
        lastRunStatus: 'passed',
      },
      {
        projectId: 'backend-api',
        projectName: 'Backend',
        runCount: 2,
        lastRunAt: '',
        lastRunStatus: 'failed',
      },
    ];

    render(
      <RunSwitcherModal
        isOpen
        onClose={onClose}
        runs={mockRuns}
        currentRunId="run-1"
        onSelectRun={() => {}}
        projects={projects}
        selectedProjectId="frontend-e2e"
      />
    );

    const trigger = screen.getByRole('button', { name: /filter runs by project/i });
    fireEvent.click(trigger);

    const searchInput = screen.getByRole('textbox', { name: /filter projects/i });
    expect(searchInput).toHaveFocus();
    expect(screen.getByRole('listbox', { name: /projects/i })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: /projects/i })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
