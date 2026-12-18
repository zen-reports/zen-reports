import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ProjectFilterDropdown from '@/components/shared/ProjectFilterDropdown';
import type { RemoteProjectSummary } from '@zen-reports/zen-core/browser';

const projects: RemoteProjectSummary[] = [
  {
    projectId: 'proj-alpha',
    projectName: 'Alpha App',
    runCount: 5,
    lastRunAt: '2026-12-01T10:00:00.000Z',
    lastRunStatus: 'passed',
  },
  {
    projectId: 'proj-beta',
    projectName: 'Beta Service',
    runCount: 2,
    lastRunAt: '2026-12-02T10:00:00.000Z',
    lastRunStatus: 'failed',
  },
];

describe('ProjectFilterDropdown', () => {
  it('renders fallbackLabel when no project is selected and does not include All projects', () => {
    render(
      <ProjectFilterDropdown projects={projects} selectedProjectId="" onSelectProject={vi.fn()} />
    );

    const trigger = screen.getByRole('button', { name: 'Filter runs by project' });
    expect(trigger).toHaveTextContent('Select project');

    fireEvent.click(trigger);
    expect(screen.queryByText('All projects')).not.toBeInTheDocument();
    expect(screen.getByText('Alpha App')).toBeInTheDocument();
    expect(screen.getByText('Beta Service')).toBeInTheDocument();
  });

  it('filters projects by search term and calls onSelectProject on selection', () => {
    const onSelectProject = vi.fn();
    render(
      <ProjectFilterDropdown
        projects={projects}
        selectedProjectId="proj-alpha"
        onSelectProject={onSelectProject}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Filter runs by project' }));

    const searchInput = screen.getByPlaceholderText(/filter projects/i);
    fireEvent.change(searchInput, { target: { value: 'beta' } });

    expect(screen.queryByRole('option', { name: /Alpha App/i })).not.toBeInTheDocument();
    expect(screen.getByText('Beta Service')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Beta Service'));
    expect(onSelectProject).toHaveBeenCalledWith('proj-beta');
  });
});
