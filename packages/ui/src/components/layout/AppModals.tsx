import {
  ConfigGeneratorModal,
  type ConfigGeneratorModalProps,
} from '@/components/layout/ConfigGeneratorModal';
import NotificationCenterModal from '@/components/layout/NotificationCenterModal';
import { ShortcutsModal } from '@/components/shared/ShortcutsModal';
import RunSwitcherModal from '@/components/shared/RunSwitcherModal';
import type {
  AppNotification,
  HistoryData,
  HistoryRun,
  RemoteProjectSummary,
} from '@zen-reports/zen-core/browser';

export interface AppModalsProps {
  historyData: HistoryData | null;
  historyError: string | null;
  effectiveRunId: string;
  projects: RemoteProjectSummary[];
  selectedProjectId: string;
  runner?: 'playwright' | 'vitest';
  activeConfig: ConfigGeneratorModalProps['activeConfig'];
  configSource?: ConfigGeneratorModalProps['configSource'];
  isRunSwitcherOpen: boolean;
  setIsRunSwitcherOpen: (open: boolean) => void;
  isConfigGeneratorOpen: boolean;
  setIsConfigGeneratorOpen: (open: boolean) => void;
  isShortcutsModalOpen: boolean;
  setIsShortcutsModalOpen: (open: boolean) => void;
  isNotificationCenterOpen: boolean;
  setIsNotificationCenterOpen: (open: boolean) => void;
  onSelectRun: (runId: string) => void;
  onActiveRunSelected: (run: HistoryRun) => void;
  onSelectProject: (projectId: string) => void;
  notifications: AppNotification[];
  unreadCount: number;
  onToggleRead: (id: string) => void;
  onMarkAllAsRead: () => void;
  isRead: (id: string) => boolean;
}

/**
 * Renders the dashboard's top-level modal dialogs (run switcher, config generator,
 * keyboard shortcuts, and notification center).
 *
 * @param props - Modal visibility state, callbacks, and contextual report data.
 * @returns Fragment containing the mounted dashboard modals.
 */
export function AppModals({
  historyData,
  historyError,
  effectiveRunId,
  projects,
  selectedProjectId,
  runner,
  activeConfig,
  configSource,
  isRunSwitcherOpen,
  setIsRunSwitcherOpen,
  isConfigGeneratorOpen,
  setIsConfigGeneratorOpen,
  isShortcutsModalOpen,
  setIsShortcutsModalOpen,
  isNotificationCenterOpen,
  setIsNotificationCenterOpen,
  onSelectRun,
  onActiveRunSelected,
  onSelectProject,
  notifications,
  unreadCount,
  onToggleRead,
  onMarkAllAsRead,
  isRead,
}: AppModalsProps) {
  return (
    <>
      {(historyData?.runs || historyError) && (
        <RunSwitcherModal
          isOpen={isRunSwitcherOpen}
          onClose={() => setIsRunSwitcherOpen(false)}
          runs={historyData?.runs ?? []}
          currentRunId={effectiveRunId}
          onSelectRun={(runId) => {
            onSelectRun(runId);
            setIsRunSwitcherOpen(false);
          }}
          onActiveRunSelected={onActiveRunSelected}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={(projectId) => {
            onSelectProject(projectId);
          }}
          historyError={historyError}
        />
      )}

      <ConfigGeneratorModal
        isOpen={isConfigGeneratorOpen}
        onClose={() => setIsConfigGeneratorOpen(false)}
        runner={runner}
        activeConfig={activeConfig}
        configSource={configSource}
      />

      <ShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />

      <NotificationCenterModal
        isOpen={isNotificationCenterOpen}
        onClose={() => setIsNotificationCenterOpen(false)}
        notifications={notifications}
        unreadCount={unreadCount}
        onToggleRead={onToggleRead}
        onMarkAllAsRead={onMarkAllAsRead}
        isRead={isRead}
      />
    </>
  );
}
