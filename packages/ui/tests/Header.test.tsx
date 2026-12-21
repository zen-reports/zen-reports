import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Header, { type HeaderProps } from '@/components/layout/Header';
import type { HistoryData, ResultSummary } from '@zen-reports/zen-core/browser';

vi.mock('@/components/layout/HeaderRunSwitcher', () => ({
  default: ({
    onSelectRun,
    onOpenFullModal,
  }: {
    onSelectRun: (runId: string) => void;
    onOpenFullModal: () => void;
  }) => (
    <div data-testid="header-run-switcher">
      <button onClick={() => onSelectRun('run-2')}>switch-run</button>
      <button onClick={onOpenFullModal}>open-full-switcher</button>
    </div>
  ),
}));

vi.mock('@/components/shared/ProjectFilterDropdown', () => ({
  default: ({ onSelectProject }: { onSelectProject?: (projectId: string) => void }) => (
    <button data-testid="project-dropdown" onClick={() => onSelectProject?.('proj-2')}>
      Switch Project
    </button>
  ),
}));

vi.mock('@/components/layout/ThemeControls', () => ({
  default: ({
    setTheme,
    setDarkMode,
  }: {
    setTheme: (theme: string) => void;
    setDarkMode: (mode: 'system' | 'light' | 'dark') => void;
  }) => (
    <div data-testid="theme-controls">
      <button onClick={() => setTheme('ocean')}>set-theme</button>
      <button onClick={() => setDarkMode('dark')}>set-dark</button>
    </div>
  ),
}));

function createProps(overrides: Partial<HeaderProps> = {}): HeaderProps {
  return {
    projectName: 'Zen Reports',
    testRunName: 'Nightly Regression',
    summary: {
      total: 10,
      passed: 9,
      failed: 1,
      skipped: 0,
      flaky: 0,
      timedOut: 0,
      interrupted: 0,
      startTime: '2026-01-01T10:00:00.000Z',
      endTime: '2026-01-01T10:05:00.000Z',
      duration: 300000,
      gitBranch: 'main',
      gitCommit: 'abc1234',
      gitCommitFull: 'abc1234567890',
      executionEnvironment: 'ci',
    } as ResultSummary,
    historyData: {
      runs: [
        { run_id: 'run-1', started_at: '2026-01-01T10:00:00.000Z' },
        { run_id: 'run-2', started_at: '2026-01-02T10:00:00.000Z' },
      ],
    } as unknown as HistoryData,
    currentRunId: 'run-1',
    isSummaryView: false,
    onSelectRun: vi.fn(),
    onOpenFullRunSwitcher: vi.fn(),
    onActiveRunSelected: vi.fn(),
    onCopyBranch: vi.fn(),
    branchCopied: false,
    onCopyCommit: vi.fn(),
    commitCopied: false,
    theme: 'bamboo',
    onThemeChange: vi.fn(),
    darkMode: 'system',
    onDarkModeChange: vi.fn(),
    projects: [],
    selectedProjectId: '',
    onSelectProject: vi.fn(),
    ...overrides,
  };
}

describe('Header', () => {
  it('renders project, run name, CI badge, git metadata, and fires copy/switcher/theme callbacks', () => {
    const props = createProps({
      executorName: 'Alice',
      executorEmail: 'alice@example.com',
    });
    render(<Header {...props} />);

    expect(screen.getByText('Zen Reports')).toBeInTheDocument();
    expect(screen.getByText('Nightly Regression')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByTestId('execution-environment')).toHaveTextContent('CI');
    expect(screen.getByText('main')).toBeInTheDocument();
    expect(screen.getByText('abc1234')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Copy branch name'));
    expect(props.onCopyBranch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText('Copy commit SHA'));
    expect(props.onCopyCommit).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('switch-run'));
    expect(props.onSelectRun).toHaveBeenCalledWith('run-2');

    fireEvent.click(screen.getByText('open-full-switcher'));
    expect(props.onOpenFullRunSwitcher).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('set-theme'));
    expect(props.onThemeChange).toHaveBeenCalledWith('ocean');

    fireEvent.click(screen.getByText('set-dark'));
    expect(props.onDarkModeChange).toHaveBeenCalledWith('dark');
  });

  it('renders fallback titles, local environment badge, copied icons, and project dropdown', () => {
    const props = createProps({
      projectName: undefined,
      testRunName: undefined,
      executorName: undefined,
      executorEmail: 'ci@example.com',
      branchCopied: true,
      commitCopied: true,
      isSummaryView: true,
      projects: [
        { project_id: 'proj-1', name: 'Project One' },
        { project_id: 'proj-2', name: 'Project Two' },
      ] as unknown as HeaderProps['projects'],
      summary: {
        ...createProps().summary!,
        executionEnvironment: 'local',
      },
    });
    render(<Header {...props} />);

    expect(screen.getByText('Playwright Test Reporter')).toBeInTheDocument();
    expect(screen.getByText('ci@example.com')).toBeInTheDocument();
    expect(screen.getByTestId('execution-environment')).toHaveTextContent('Local');
    expect(screen.queryByTestId('header-run-switcher')).toBeNull();

    fireEvent.click(screen.getByTestId('project-dropdown'));
    expect(props.onSelectProject).toHaveBeenCalledWith('proj-2');
  });
});
