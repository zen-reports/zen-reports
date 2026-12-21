import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppModals, type AppModalsProps } from '@/components/layout/AppModals';
import type { HistoryData } from '@zen-reports/zen-core/browser';

vi.mock('@/components/shared/RunSwitcherModal', () => ({
  default: ({
    isOpen,
    onClose,
    onSelectRun,
    onSelectProject,
  }: {
    isOpen: boolean;
    onClose: () => void;
    onSelectRun: (runId: string) => void;
    onSelectProject: (projectId: string) => void;
  }) =>
    isOpen ? (
      <div data-testid="run-switcher-modal">
        <button onClick={onClose}>close-run-switcher</button>
        <button onClick={() => onSelectRun('run-2')}>select-run-2</button>
        <button onClick={() => onSelectProject('proj-2')}>select-proj-2</button>
      </div>
    ) : null,
}));

vi.mock('@/components/layout/ConfigGeneratorModal', () => ({
  ConfigGeneratorModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <div data-testid="config-generator-modal">
        <button onClick={onClose}>close-config</button>
      </div>
    ) : null,
}));

vi.mock('@/components/shared/ShortcutsModal', () => ({
  ShortcutsModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <div data-testid="shortcuts-modal">
        <button onClick={onClose}>close-shortcuts</button>
      </div>
    ) : null,
}));

vi.mock('@/components/layout/NotificationCenterModal', () => ({
  default: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <div data-testid="notification-center-modal">
        <button onClick={onClose}>close-notifications</button>
      </div>
    ) : null,
}));

function createProps(overrides: Partial<AppModalsProps> = {}): AppModalsProps {
  return {
    historyData: {
      runs: [{ run_id: 'run-1', started_at: '2026-01-01T00:00:00Z' }],
    } as unknown as HistoryData,
    historyError: null,
    effectiveRunId: 'run-1',
    projects: [],
    selectedProjectId: 'proj-1',
    runner: 'playwright',
    activeConfig: {},
    configSource: undefined,
    isRunSwitcherOpen: true,
    setIsRunSwitcherOpen: vi.fn(),
    isConfigGeneratorOpen: true,
    setIsConfigGeneratorOpen: vi.fn(),
    isShortcutsModalOpen: true,
    setIsShortcutsModalOpen: vi.fn(),
    isNotificationCenterOpen: true,
    setIsNotificationCenterOpen: vi.fn(),
    onSelectRun: vi.fn(),
    onActiveRunSelected: vi.fn(),
    onSelectProject: vi.fn(),
    notifications: [],
    unreadCount: 0,
    onToggleRead: vi.fn(),
    onMarkAllAsRead: vi.fn(),
    isRead: vi.fn(() => false),
    ...overrides,
  };
}

describe('AppModals', () => {
  it('wires close, select run, and select project callbacks for all modals', () => {
    const props = createProps();
    render(<AppModals {...props} />);

    fireEvent.click(screen.getByText('close-run-switcher'));
    expect(props.setIsRunSwitcherOpen).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByText('select-run-2'));
    expect(props.onSelectRun).toHaveBeenCalledWith('run-2');
    expect(props.setIsRunSwitcherOpen).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByText('select-proj-2'));
    expect(props.onSelectProject).toHaveBeenCalledWith('proj-2');

    fireEvent.click(screen.getByText('close-config'));
    expect(props.setIsConfigGeneratorOpen).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByText('close-shortcuts'));
    expect(props.setIsShortcutsModalOpen).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByText('close-notifications'));
    expect(props.setIsNotificationCenterOpen).toHaveBeenCalledWith(false);
  });

  it('does not mount RunSwitcherModal when neither history runs nor historyError exist', () => {
    const props = createProps({ historyData: null, historyError: null });
    render(<AppModals {...props} />);

    expect(screen.queryByTestId('run-switcher-modal')).toBeNull();
  });

  it('mounts RunSwitcherModal when historyError is present even without historyData', () => {
    const props = createProps({ historyData: null, historyError: 'Failed to load history' });
    render(<AppModals {...props} />);

    expect(screen.getByTestId('run-switcher-modal')).toBeTruthy();
  });
});
