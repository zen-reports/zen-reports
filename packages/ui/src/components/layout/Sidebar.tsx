import React, { useCallback, useEffect, useRef, useState } from 'react';
import logoRaw from '@/assets/logo.svg?raw';
import logoDarkRaw from '@/assets/logo-dark.svg?raw';
import pkg from '../../../package.json';

const logo = `data:image/svg+xml;utf8,${encodeURIComponent(logoRaw)}`;
const logoDark = `data:image/svg+xml;utf8,${encodeURIComponent(logoDarkRaw)}`;

export type TabKey =
  'overview' | 'projects' | 'suites' | 'files' | 'failures' | 'history' | 'insights' | 'trends';

const TABS: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  {
    key: 'overview',
    label: 'Overview',
    icon: (
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z"
        />
      </svg>
    ),
  },
  {
    key: 'projects',
    label: 'Projects',
    icon: (
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M3.75 4.5h16.5m-16.5 3.75h16.5"
        />
      </svg>
    ),
  },
  {
    key: 'suites',
    label: 'Suites',
    icon: (
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z"
        />
      </svg>
    ),
  },
  {
    key: 'files',
    label: 'Files',
    icon: (
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
        />
      </svg>
    ),
  },
  {
    key: 'failures',
    label: 'Failures',
    icon: (
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
        />
      </svg>
    ),
  },
  {
    key: 'history',
    label: 'History',
    icon: (
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z"
        />
      </svg>
    ),
  },
  {
    key: 'insights',
    label: 'Insights',
    icon: (
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z"
        />
      </svg>
    ),
  },
  {
    key: 'trends',
    label: 'Trends',
    icon: (
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.25 18L9 11.25l4.306 4.307a.5.5 0 00.71 0l7.234-7.234M21 8.25V12M21 8.25H17.25"
        />
      </svg>
    ),
  },
];

function SidebarItem({
  buttonRef,
  icon,
  label,
  isActive,
  onClick,
  badge,
  disabledBadge,
  isCollapsed,
  shortcutKey,
}: {
  buttonRef?: (el: HTMLButtonElement | null) => void;
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
  badge?: number;
  disabledBadge?: boolean;
  isCollapsed?: boolean;
  shortcutKey?: string;
}) {
  return (
    <button
      ref={buttonRef}
      onClick={onClick}
      title={
        isCollapsed
          ? disabledBadge
            ? `${label} (${shortcutKey}) (History recording disabled)`
            : `${label} (${shortcutKey})`
          : undefined
      }
      className={`group relative z-10 flex w-full items-center ${
        isCollapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'
      } cursor-pointer rounded-md text-sm font-semibold transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-blue/50 ${
        isActive
          ? 'font-bold text-accent-blue dark:text-accent-blue'
          : 'font-medium text-text-body-mid hover:bg-surface-100 hover:text-text-ink dark:text-text-body-mid dark:hover:bg-surface-100 dark:hover:text-text-on-primary'
      }`}
    >
      <span
        className={`shrink-0 transition-colors ${
          isActive
            ? 'text-accent-blue dark:text-accent-blue'
            : 'text-text-body-mid group-hover:text-text-ink dark:text-text-body-mid dark:group-hover:text-text-on-primary'
        }`}
      >
        {icon}
      </span>
      {!isCollapsed && <span className="truncate">{label}</span>}
      {!isCollapsed && (
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {shortcutKey && (
            <kbd className="hidden h-4.5 min-w-4.5 items-center justify-center rounded border border-border-default/60 bg-surface-100/60 px-1 text-[11px] leading-none font-medium text-text-muted opacity-0 transition-opacity group-hover:opacity-100 sm:inline-flex dark:bg-surface-200/50">
              {shortcutKey}
            </kbd>
          )}
          {badge !== undefined && badge > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-danger-500 px-1.5 text-[11px] font-bold text-white shadow-xs dark:text-surface-950">
              {badge}
            </span>
          )}
          {disabledBadge && (
            <span
              title="History recording disabled"
              className="flex size-5 shrink-0 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300"
            >
              <svg
                className="size-3 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
                />
              </svg>
            </span>
          )}
        </div>
      )}
      {isCollapsed && badge !== undefined && badge > 0 && (
        <span className="absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger-500 px-1 text-[10px] font-bold text-white shadow-xs dark:text-surface-950">
          {badge}
        </span>
      )}
      {isCollapsed && disabledBadge && (
        <span
          title="History recording disabled"
          className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-amber-500 text-white shadow-xs dark:text-surface-950"
        >
          !
        </span>
      )}
    </button>
  );
}

interface SidebarProps {
  activeTab: TabKey;
  setActiveTab: (tab: TabKey) => void;
  isCollapsed: boolean;
  setIsCollapsed: (collapsed: boolean) => void;
  failedCount: number;
  timedOutCount: number;
  interruptedCount: number;
  isHistoryDisabled: boolean;
  isMinimalReport?: boolean;
  /** Test runner that generated the displayed report (drives the brand subtitle). */
  runner?: 'playwright' | 'vitest';
  notificationCount?: number;
  totalNotificationCount?: number;
  onOpenNotifications?: () => void;
  onOpenConfigGenerator?: () => void;
  onOpenHelp?: () => void;
}

/**
 * Sidebar navigation component for Zen Reports, including page tabs, brand logo,
 * collapse toggle, notification center, and utility modals.
 *
 * @param props - Sidebar properties.
 * @param props.activeTab - Currently selected tab key.
 * @param props.setActiveTab - Callback to change active tab.
 * @param props.isCollapsed - Whether the sidebar is collapsed to icon-only mode.
 * @param props.setIsCollapsed - Callback to toggle sidebar collapse state.
 * @param props.failedCount - Total number of failed test cases.
 * @param props.timedOutCount - Total number of timed out test cases.
 * @param props.interruptedCount - Total number of interrupted test cases.
 * @param props.isHistoryDisabled - Whether historical features are disabled.
 * @param props.isMinimalReport - Whether report is running in minimal mode.
 * @param props.runner - Test runner that generated the report; selects the subtitle wording.
 * @param props.notificationCount - Number of unread notifications to display on badge.
 * @param props.totalNotificationCount - Total number of notifications across read and unread states.
 * @param props.onOpenNotifications - Callback to open the Notification Center modal.
 * @param props.onOpenConfigGenerator - Callback to open the Config Generator modal.
 * @param props.onOpenHelp - Callback to open the Shortcuts cheatsheet modal.
 * @returns The rendered sidebar aside element.
 */
export default function Sidebar({
  activeTab,
  setActiveTab,
  isCollapsed,
  setIsCollapsed,
  failedCount,
  timedOutCount,
  interruptedCount,
  isHistoryDisabled,
  isMinimalReport,
  runner,
  notificationCount = 0,
  totalNotificationCount = 0,
  onOpenNotifications,
  onOpenConfigGenerator,
  onOpenHelp,
}: SidebarProps) {
  const navContainerRef = useRef<HTMLElement>(null);
  const tabButtonsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicatorStyle, setIndicatorStyle] = useState<{
    top: number;
    height: number;
    opacity: number;
  }>({ top: 0, height: 0, opacity: 0 });

  const visibleTabs = isMinimalReport
    ? TABS.filter(
        (t) =>
          t.key !== 'projects' && t.key !== 'history' && t.key !== 'insights' && t.key !== 'trends'
      )
    : TABS;

  const updateIndicator = useCallback(() => {
    const container = navContainerRef.current;
    const activeButton = tabButtonsRef.current[activeTab];
    if (!container || !activeButton) return;

    const containerRect = container.getBoundingClientRect();
    const activeRect = activeButton.getBoundingClientRect();

    setIndicatorStyle({
      top: activeRect.top - containerRect.top,
      height: activeRect.height,
      opacity: 1,
    });
  }, [activeTab]);

  useEffect(() => {
    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [updateIndicator, visibleTabs]);

  return (
    <aside
      className={`flex flex-col border-r border-border-default bg-surface-50 transition-all duration-200 ${
        isCollapsed ? 'w-16 min-w-16 shrink-0' : 'w-52 min-w-52 shrink-0'
      }`}
    >
      {/* Sidebar Header (Aligned with Main Top Bar) */}
      <div
        className={`flex h-24 border-b border-border-default ${
          isCollapsed
            ? 'items-center justify-center px-2'
            : 'min-w-0 flex-col justify-between px-4 py-3'
        }`}
      >
        {isCollapsed ? (
          <a
            href="https://zenreports.dev"
            target="_blank"
            rel="noopener noreferrer"
            className="group cursor-pointer p-1"
            title={`Zen Reports v${pkg.version}`}
          >
            <img
              src={logo}
              alt="Zen Reports"
              className="size-9 shrink-0 object-contain drop-shadow-xs transition-transform group-hover:scale-105 dark:hidden"
            />
            <img
              src={logoDark}
              alt="Zen Reports"
              className="hidden size-9 shrink-0 object-contain drop-shadow-xs transition-transform group-hover:scale-105 dark:block"
            />
          </a>
        ) : (
          <>
            {/* Top Row: Logo, Brand Link & Version */}
            <div className="flex min-w-0 items-center gap-3">
              <a
                href="https://zenreports.dev"
                target="_blank"
                rel="noopener noreferrer"
                className="group shrink-0 cursor-pointer"
                title={`Zen Reports v${pkg.version}`}
              >
                <img
                  src={logo}
                  alt="Zen Reports"
                  className="size-9 shrink-0 object-contain drop-shadow-xs transition-transform group-hover:scale-105 dark:hidden"
                />
                <img
                  src={logoDark}
                  alt="Zen Reports"
                  className="hidden size-9 shrink-0 object-contain drop-shadow-xs transition-transform group-hover:scale-105 dark:block"
                />
              </a>
              <div className="flex min-w-0 flex-col justify-center">
                <a
                  href="https://zenreports.dev"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group inline-flex cursor-pointer items-center gap-1.5 truncate text-base leading-tight font-bold tracking-tight text-accent-blue transition-colors hover:underline dark:text-accent-blue"
                  title={`Zen Reports (opens in new tab)`}
                >
                  <span className="truncate">Zen Reports</span>
                  <svg
                    className="size-3.5 shrink-0 text-text-muted transition-colors group-hover:text-accent-blue"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    <polyline points="15 3 21 3 21 9" />
                    <line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                </a>
                <span className="mt-0.5 text-[11px] leading-tight font-normal text-text-muted select-none dark:text-surface-700">
                  v{pkg.version}
                </span>
              </div>
            </div>

            {/* Bottom Row: Subtitle covering optimal width */}
            <div className="truncate text-xs font-semibold tracking-tight text-text-body-mid select-none dark:text-text-muted">
              Beautiful {runner === 'vitest' ? 'Vitest' : 'Playwright'} Reports
            </div>
          </>
        )}
      </div>

      {/* Nav */}
      <nav
        ref={navContainerRef}
        className={`relative flex-1 space-y-1 ${isCollapsed ? 'px-2' : 'px-3'} overflow-hidden py-2`}
      >
        {/* Sliding Active Pill Indicator */}
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(0, ${indicatorStyle.top}px, 0)`,
            top: 0,
            left: isCollapsed ? 8 : 12,
            right: isCollapsed ? 8 : 12,
            height: `${indicatorStyle.height}px`,
            opacity: indicatorStyle.opacity,
          }}
          className="pointer-events-none absolute rounded-md bg-canvas shadow-sm ring-1 shadow-black/8 ring-border-default/80 transition-transform duration-250 ease-[cubic-bezier(0.2,0,0,1)] dark:bg-accent-blue/25 dark:ring-accent-blue/40"
        >
          <span className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-accent-blue dark:bg-accent-blue" />
        </div>

        {visibleTabs.map((tab, idx) => (
          <SidebarItem
            key={tab.key}
            buttonRef={(el) => {
              tabButtonsRef.current[tab.key] = el;
            }}
            icon={tab.icon}
            label={tab.label}
            isActive={activeTab === tab.key}
            onClick={() => setActiveTab(tab.key)}
            shortcutKey={idx < 9 ? String(idx + 1) : undefined}
            badge={
              tab.key === 'failures' ? failedCount + timedOutCount + interruptedCount : undefined
            }
            disabledBadge={
              isHistoryDisabled &&
              (tab.key === 'history' || tab.key === 'insights' || tab.key === 'trends')
            }
            isCollapsed={isCollapsed}
          />
        ))}
      </nav>

      {/* Sidebar Footer with Notifications, Config Generator, Shortcuts Help & Collapse/Expand Toggle */}
      <div className="space-y-1 border-t border-border-default p-2">
        {onOpenNotifications && (
          <button
            type="button"
            onClick={onOpenNotifications}
            className={`flex w-full items-center ${
              isCollapsed ? 'relative justify-center p-2' : 'justify-between px-3 py-2'
            } group cursor-pointer rounded-md text-xs font-semibold text-text-body-mid transition-colors hover:bg-surface-100 hover:text-text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-blue/50 dark:text-text-muted dark:hover:bg-surface-100 dark:hover:text-text-on-primary`}
            title={
              isCollapsed
                ? notificationCount > 0
                  ? `Notifications (${notificationCount} unread) (o)`
                  : 'Notifications (o)'
                : undefined
            }
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <svg
                className="size-4 shrink-0 text-text-body-mid transition-colors group-hover:text-accent-blue dark:text-text-muted dark:group-hover:text-accent-blue"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {!isCollapsed && <span className="truncate">Notifications</span>}
            </div>
            {!isCollapsed ? (
              <div className="flex shrink-0 items-center gap-1.5">
                {notificationCount > 0 ? (
                  <span
                    aria-label={`${notificationCount} unread notification${notificationCount > 1 ? 's' : ''}`}
                    className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white shadow-xs dark:text-surface-950"
                  >
                    {notificationCount}
                  </span>
                ) : totalNotificationCount > 0 ? (
                  <span
                    aria-label={`${totalNotificationCount} read notification${totalNotificationCount > 1 ? 's' : ''}`}
                    className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full border border-border-default bg-surface-200 px-1 text-[10px] font-semibold text-text-muted shadow-2xs dark:bg-surface-100"
                  >
                    {totalNotificationCount}
                  </span>
                ) : null}
                <kbd className="hidden h-4.5 min-w-4.5 items-center justify-center rounded border border-border-default/60 bg-surface-100/60 px-1 text-[11px] leading-none font-medium text-text-muted opacity-0 transition-opacity group-hover:opacity-100 sm:inline-flex dark:bg-surface-200/50">
                  o
                </kbd>
              </div>
            ) : notificationCount > 0 ? (
              <span
                aria-label={`${notificationCount} unread notification${notificationCount > 1 ? 's' : ''}`}
                className="absolute top-1 right-1 flex size-2.5 rounded-full bg-amber-500 ring-2 ring-canvas"
              />
            ) : totalNotificationCount > 0 ? (
              <span
                aria-label={`${totalNotificationCount} read notification${totalNotificationCount > 1 ? 's' : ''}`}
                className="absolute top-1 right-1 flex size-2 rounded-full bg-surface-200 ring-1 ring-canvas dark:bg-surface-100"
              />
            ) : null}
          </button>
        )}
        {onOpenConfigGenerator && (
          <button
            type="button"
            onClick={onOpenConfigGenerator}
            className={`flex w-full items-center ${
              isCollapsed ? 'justify-center p-2' : 'justify-between px-3 py-2'
            } group cursor-pointer rounded-md text-xs font-semibold text-text-body-mid transition-colors hover:bg-surface-100 hover:text-text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-blue/50 dark:text-text-muted dark:hover:bg-surface-100 dark:hover:text-text-on-primary`}
            title={isCollapsed ? 'Playwright Config Generator (c)' : undefined}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <svg
                className="size-4 shrink-0 text-text-body-mid transition-colors group-hover:text-accent-blue dark:text-text-muted dark:group-hover:text-accent-blue"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.75}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.332.184.735.2 1.08.047l1.196-.532a1.125 1.125 0 011.396.346l1.296 2.245a1.125 1.125 0 01-.286 1.411l-1.02.825a1.125 1.125 0 00-.41 1.047c.074.394.074.8 0 1.194a1.125 1.125 0 00.41 1.047l1.02.825c.394.318.52.85.286 1.411l-1.296 2.245a1.125 1.125 0 01-1.396.346l-1.196-.532a1.125 1.125 0 00-1.08.047c-.332.184-.582.496-.645.87l-.213 1.281c-.09.542-.56.94-1.11.94h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281a1.125 1.125 0 00-.645-.87 1.125 1.125 0 00-1.08-.047l-1.196.532a1.125 1.125 0 01-1.396-.346l-1.296-2.245a1.125 1.125 0 01.286-1.411l1.02-.825a1.125 1.125 0 00.41-1.047 7.15 7.15 0 010-1.194 1.125 1.125 0 00-.41-1.047l-1.02-.825a1.125 1.125 0 01-.286-1.411l1.296-2.245a1.125 1.125 0 011.396-.346l1.196.532c.345.153.748.137 1.08-.047.332-.184.582-.496.645-.87l.213-1.281z"
                />
                <circle cx="12" cy="12" r="3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {!isCollapsed && <span className="truncate">Config Generator</span>}
            </div>
            {!isCollapsed && (
              <kbd className="hidden h-4.5 min-w-4.5 items-center justify-center rounded border border-border-default/60 bg-surface-100/60 px-1 text-[11px] leading-none font-medium text-text-muted opacity-0 transition-opacity group-hover:opacity-100 sm:inline-flex dark:bg-surface-200/50">
                c
              </kbd>
            )}
          </button>
        )}
        {onOpenHelp && (
          <button
            type="button"
            onClick={onOpenHelp}
            className={`flex w-full items-center ${
              isCollapsed ? 'justify-center p-2' : 'justify-between px-3 py-2'
            } group cursor-pointer rounded-md text-xs font-semibold text-text-body-mid transition-colors hover:bg-surface-100 hover:text-text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-blue/50 dark:text-text-muted dark:hover:bg-surface-100 dark:hover:text-text-on-primary`}
            title={isCollapsed ? 'Keyboard Shortcuts (?)' : undefined}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <svg
                className="size-4 shrink-0 text-text-body-mid transition-colors group-hover:text-accent-blue dark:text-text-muted dark:group-hover:text-accent-blue"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect width="20" height="16" x="2" y="4" rx="2" ry="2" />
                <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10" />
              </svg>
              {!isCollapsed && <span className="truncate">Shortcuts</span>}
            </div>
            {!isCollapsed && (
              <kbd className="hidden h-4.5 min-w-4.5 items-center justify-center rounded border border-border-default/60 bg-surface-100/60 px-1 text-[11px] leading-none font-medium text-text-muted opacity-0 transition-opacity group-hover:opacity-100 sm:inline-flex dark:bg-surface-200/50">
                ?
              </kbd>
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => setIsCollapsed(!isCollapsed)}
          data-testid="sidebar-collapse"
          className={`flex w-full items-center ${
            isCollapsed ? 'justify-center p-2' : 'justify-between px-3 py-2'
          } group cursor-pointer rounded-md text-xs font-semibold text-text-body-mid transition-colors hover:bg-surface-100 hover:text-text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-blue/50 dark:text-text-muted dark:hover:bg-surface-100 dark:hover:text-text-on-primary`}
          title={isCollapsed ? 'Expand sidebar (\\)' : 'Collapse sidebar (\\)'}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <svg
              className={`size-4 shrink-0 transition-transform duration-200 ${
                isCollapsed ? '' : 'rotate-180'
              }`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.75}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
            </svg>
            {!isCollapsed && <span className="truncate">Collapse</span>}
          </div>
          {!isCollapsed && (
            <kbd className="hidden h-4.5 min-w-4.5 items-center justify-center rounded border border-border-default/60 bg-surface-100/60 px-1 text-[11px] leading-none font-medium text-text-muted opacity-0 transition-opacity group-hover:opacity-100 sm:inline-flex dark:bg-surface-200/50">
              \
            </kbd>
          )}
        </button>
      </div>
    </aside>
  );
}
