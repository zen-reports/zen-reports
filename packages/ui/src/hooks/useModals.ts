import { useState } from 'react';

/**
 * Consolidated open/close state for the dashboard's top-level modals.
 *
 * @returns Modal visibility flags and state setters.
 */
export function useModals() {
  const [isRunSwitcherOpen, setIsRunSwitcherOpen] = useState(false);
  const [isConfigGeneratorOpen, setIsConfigGeneratorOpen] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);

  return {
    isRunSwitcherOpen,
    setIsRunSwitcherOpen,
    isConfigGeneratorOpen,
    setIsConfigGeneratorOpen,
    isShortcutsModalOpen,
    setIsShortcutsModalOpen,
    isNotificationCenterOpen,
    setIsNotificationCenterOpen,
  };
}
