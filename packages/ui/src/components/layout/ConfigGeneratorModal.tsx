import { useState, useMemo, useRef, useEffect } from 'react';
import BaseModal from '../shared/BaseModal';
import InfoTooltip from '../shared/InfoTooltip';
import DropdownSelect from '../shared/DropdownSelect';
import type { DropdownSelectOption } from '../shared/DropdownSelect';
import { copyToClipboard } from '@/utils/clipboard';
import { parseDarkMode } from '@zen-reports/zen-core/browser';
import {
  buildLocalHistoryConfig,
  formatMaxAttachmentSizeMib,
  GEAR_ICON_PATH,
  buildRemoteHistoryConfig,
  escapeSnippetString,
  ModifiedDot,
  REMOTE_ENV,
  REMOTE_MAX_ATTACHMENT_DEFAULT_MIB,
  REMOTE_TIMEOUT_DEFAULT_MS,
  REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS,
} from './configGeneratorHelpers';
import { ConfigGeneratorHistorySection } from './ConfigGeneratorHistorySection';
import { ConfigGeneratorPreview } from './ConfigGeneratorPreview';
import type { ConfigGeneratorModalProps, ConfigLine, ConfigState } from './configGeneratorHelpers';

export type { ConfigGeneratorModalProps, ConfigLine };

// Theme dropdown options
const THEME_OPTIONS: DropdownSelectOption<'Bamboo' | 'Lotus' | 'Oasis'>[] = [
  { value: 'Bamboo', label: 'Bamboo (Green / Classic)' },
  { value: 'Lotus', label: 'Lotus (Indigo / Lime)' },
  { value: 'Oasis', label: 'Oasis (Electric Blue / Navy)' },
];

// Dark mode state dropdown options
const DARK_MODE_OPTIONS: DropdownSelectOption<'system' | 'true' | 'false'>[] = [
  { value: 'system', label: 'Follow OS (system)' },
  { value: 'true', label: 'Dark Mode Always' },
  { value: 'false', label: 'Light Mode Always' },
];

// Console progress dropdown options
const CONSOLE_PROGRESS_OPTIONS: DropdownSelectOption<'auto' | 'line' | 'dot' | 'false'>[] = [
  { value: 'auto', label: 'Auto (detect TTY)' },
  { value: 'line', label: 'Single Line Ticker' },
  { value: 'dot', label: 'Multi-Line Dot Mode' },
  { value: 'false', label: 'Disabled (Silent)' },
];

// Auto-open report dropdown options
const AUTO_OPEN_OPTIONS: DropdownSelectOption<'never' | 'always' | 'on-failure-only'>[] = [
  { value: 'never', label: 'Never' },
  { value: 'on-failure-only', label: 'On Failure Only' },
  { value: 'always', label: 'Always' },
];

/**
 * Interactive modal that allows users to configure Zen Reports options and copy ready-to-use Playwright or Vitest configuration code. Remote history mode surfaces server credentials as environment-variable guidance and editable project/run identifiers, emitting them into the generated snippet.
 *
 * @param props - Modal properties including open status, close handler, active reporter configuration, and the source of those configuration values.
 * @returns Config generator modal dialog component.
 */
export function ConfigGeneratorModal({
  isOpen,
  onClose,
  runner,
  activeConfig,
  configSource,
}: ConfigGeneratorModalProps) {
  const isVitest = runner === 'vitest';
  // Baseline initial config from current active test run
  const initialConfig = useMemo<ConfigState>(() => {
    const dark = parseDarkMode(activeConfig?.darkMode);
    const darkVal: 'system' | 'true' | 'false' =
      dark === 'dark' ? 'true' : dark === 'light' ? 'false' : 'system';

    const activeHistory = activeConfig?.history;
    let historyVal: 'auto' | 'enabled' | 'disabled' | 'remote' = 'auto';
    let initProjectId = '';
    let initRunId = '';
    let initFallbackToLocal = true;
    let initTimeoutMs = String(REMOTE_TIMEOUT_DEFAULT_MS);
    let initUploadTimeoutMs = String(REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS);
    let initMaxAttachmentSizeMib = String(REMOTE_MAX_ATTACHMENT_DEFAULT_MIB);
    let initDbFilename = 'history.db';
    let initWindowSize = '50';
    let initMaxRuns = '1000';

    if (activeHistory !== undefined) {
      if (
        activeHistory === false ||
        (typeof activeHistory === 'object' &&
          activeHistory !== null &&
          activeHistory.mode === 'off')
      ) {
        historyVal = 'disabled';
      } else if (activeHistory === true) {
        historyVal = 'enabled';
      } else if (typeof activeHistory === 'object' && activeHistory !== null) {
        if (activeHistory.mode === 'remote') {
          historyVal = 'remote';
          if (activeHistory.runId) initRunId = String(activeHistory.runId);
          if (typeof activeHistory.fallbackToLocal === 'boolean') {
            initFallbackToLocal = activeHistory.fallbackToLocal;
          }
          if (activeHistory.timeoutMs != null) initTimeoutMs = String(activeHistory.timeoutMs);
          if (activeHistory.projectId) initProjectId = String(activeHistory.projectId);
          if (activeHistory.uploadTimeoutMs != null) {
            initUploadTimeoutMs = String(activeHistory.uploadTimeoutMs);
          }
          if (activeHistory.maxAttachmentSizeBytes != null) {
            initMaxAttachmentSizeMib = formatMaxAttachmentSizeMib(
              activeHistory.maxAttachmentSizeBytes
            );
          }
        } else {
          // Explicit local mode object: surface the customizable option so its settings stay editable.
          historyVal = 'enabled';
          if (activeHistory.projectId) initProjectId = String(activeHistory.projectId);
          if ('dbFilename' in activeHistory && activeHistory.dbFilename) {
            initDbFilename = String(activeHistory.dbFilename);
          } else if ('dbPath' in activeHistory && activeHistory.dbPath) {
            // Strip dirname if user previously passed path
            const parts = String(activeHistory.dbPath).split(/[/\\]/);
            initDbFilename = parts[parts.length - 1] || 'history.db';
          }
          if (activeHistory.windowSize != null) initWindowSize = String(activeHistory.windowSize);
          if (activeHistory.maxRuns != null) initMaxRuns = String(activeHistory.maxRuns);
        }
      }
    } else if (activeConfig?.enableHistory === false) {
      historyVal = 'disabled';
    } else if (activeConfig?.enableHistory === true) {
      historyVal = 'enabled';
    } else {
      historyVal = 'auto';
    }

    const resolvedOutputDir = activeConfig?.outputDir || 'zen-report';

    return {
      outputDir: resolvedOutputDir,
      projectName: activeConfig?.projectName || 'Test Automation Project',
      testRunName: activeConfig?.testRunName || 'Nightly Build #{N}',
      testEnvironment: activeConfig?.testEnvironment || '',
      theme: (activeConfig?.theme as 'Bamboo' | 'Lotus' | 'Oasis') || 'Bamboo',
      darkMode: darkVal,
      singleSummaryFile: activeConfig?.singleSummaryFile ?? false,
      minimalReport: activeConfig?.minimalReport ?? false,
      historyMode: historyVal,
      consoleProgress: 'auto',
      openAutomatically: (activeConfig?.openAutomatically || 'never') as
        'never' | 'always' | 'on-failure-only',
      projectId: initProjectId,
      runId: initRunId,
      fallbackToLocal: initFallbackToLocal,
      timeoutMs: initTimeoutMs,
      uploadTimeoutMs: initUploadTimeoutMs,
      maxAttachmentSizeMib: initMaxAttachmentSizeMib,
      dbFilename: initDbFilename,
      windowSize: initWindowSize,
      maxRuns: initMaxRuns,
    };
  }, [activeConfig]);

  // Working state initialized with active report values
  const [format, setFormat] = useState<'ts' | 'js'>('ts');

  const [outputDir, setOutputDir] = useState(initialConfig.outputDir);
  const [projectName, setProjectName] = useState(initialConfig.projectName);
  const [testRunName, setTestRunName] = useState(initialConfig.testRunName);
  const [testEnvironment, setTestEnvironment] = useState(initialConfig.testEnvironment);
  const [theme, setTheme] = useState<'Bamboo' | 'Lotus' | 'Oasis'>(initialConfig.theme);
  const [darkMode, setDarkMode] = useState<'system' | 'true' | 'false'>(initialConfig.darkMode);
  const [singleSummaryFile, setSingleSummaryFile] = useState(initialConfig.singleSummaryFile);
  const [minimalReport, setMinimalReport] = useState(initialConfig.minimalReport);
  const [historyMode, setHistoryMode] = useState<'auto' | 'enabled' | 'disabled' | 'remote'>(
    initialConfig.historyMode
  );
  const [consoleProgress, setConsoleProgress] = useState<'auto' | 'line' | 'dot' | 'false'>(
    initialConfig.consoleProgress
  );
  const [openAutomatically, setOpenAutomatically] = useState<
    'never' | 'always' | 'on-failure-only'
  >(initialConfig.openAutomatically);

  const [projectId, setProjectId] = useState(initialConfig.projectId);
  const [runId, setRunId] = useState(initialConfig.runId);
  const [fallbackToLocal, setFallbackToLocal] = useState(initialConfig.fallbackToLocal);
  const [timeoutMs, setTimeoutMs] = useState(initialConfig.timeoutMs);
  const [uploadTimeoutMs, setUploadTimeoutMs] = useState(initialConfig.uploadTimeoutMs);
  const [maxAttachmentSizeMib, setMaxAttachmentSizeMib] = useState(
    initialConfig.maxAttachmentSizeMib
  );

  const [dbFilename, setDbFilename] = useState(initialConfig.dbFilename);
  const [windowSize, setWindowSize] = useState(initialConfig.windowSize);
  const [maxRuns, setMaxRuns] = useState(initialConfig.maxRuns);

  const [isHistoryDetailsOpen, setIsHistoryDetailsOpen] = useState(false);

  const [copied, setCopied] = useState(false);

  // Sync state when modal transitions to open
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setOutputDir(initialConfig.outputDir);
      setProjectName(initialConfig.projectName);
      setTestRunName(initialConfig.testRunName);
      setTestEnvironment(initialConfig.testEnvironment);
      setTheme(initialConfig.theme);
      setDarkMode(initialConfig.darkMode);
      setSingleSummaryFile(initialConfig.singleSummaryFile);
      setMinimalReport(initialConfig.minimalReport);
      setHistoryMode(initialConfig.historyMode);
      setConsoleProgress(initialConfig.consoleProgress);
      setOpenAutomatically(initialConfig.openAutomatically);
      setProjectId(initialConfig.projectId);
      setRunId(initialConfig.runId);
      setFallbackToLocal(initialConfig.fallbackToLocal);
      setTimeoutMs(initialConfig.timeoutMs);
      setUploadTimeoutMs(initialConfig.uploadTimeoutMs);
      setMaxAttachmentSizeMib(initialConfig.maxAttachmentSizeMib);
      setDbFilename(initialConfig.dbFilename);
      setWindowSize(initialConfig.windowSize);
      setMaxRuns(initialConfig.maxRuns);
      setIsHistoryDetailsOpen(false);
    }
  }

  const handleResetAll = () => {
    setOutputDir(initialConfig.outputDir);
    setProjectName(initialConfig.projectName);
    setTestRunName(initialConfig.testRunName);
    setTestEnvironment(initialConfig.testEnvironment);
    setTheme(initialConfig.theme);
    setDarkMode(initialConfig.darkMode);
    setSingleSummaryFile(initialConfig.singleSummaryFile);
    setMinimalReport(initialConfig.minimalReport);
    setHistoryMode(initialConfig.historyMode);
    setConsoleProgress(initialConfig.consoleProgress);
    setOpenAutomatically(initialConfig.openAutomatically);
    setProjectId(initialConfig.projectId);
    setRunId(initialConfig.runId);
    setFallbackToLocal(initialConfig.fallbackToLocal);
    setTimeoutMs(initialConfig.timeoutMs);
    setUploadTimeoutMs(initialConfig.uploadTimeoutMs);
    setMaxAttachmentSizeMib(initialConfig.maxAttachmentSizeMib);
    setDbFilename(initialConfig.dbFilename);
    setWindowSize(initialConfig.windowSize);
    setMaxRuns(initialConfig.maxRuns);
    setIsHistoryDetailsOpen(false);
  };

  // Difference detection against baseline
  const isOutputDirChanged = outputDir !== initialConfig.outputDir;
  const isProjectNameChanged = projectName !== initialConfig.projectName;
  const isTestRunNameChanged = testRunName !== initialConfig.testRunName;
  const isTestEnvironmentChanged = testEnvironment !== initialConfig.testEnvironment;
  const isThemeChanged = theme !== initialConfig.theme;
  const isDarkModeChanged = darkMode !== initialConfig.darkMode;
  const isSingleSummaryFileChanged = singleSummaryFile !== initialConfig.singleSummaryFile;
  const isMinimalReportChanged = minimalReport !== initialConfig.minimalReport;
  const isHistoryModeChanged =
    historyMode !== initialConfig.historyMode ||
    (historyMode === 'remote' &&
      (projectId !== initialConfig.projectId ||
        runId !== initialConfig.runId ||
        fallbackToLocal !== initialConfig.fallbackToLocal ||
        timeoutMs !== initialConfig.timeoutMs ||
        uploadTimeoutMs !== initialConfig.uploadTimeoutMs ||
        maxAttachmentSizeMib !== initialConfig.maxAttachmentSizeMib)) ||
    (historyMode === 'enabled' &&
      (projectId !== initialConfig.projectId ||
        dbFilename !== initialConfig.dbFilename ||
        windowSize !== initialConfig.windowSize ||
        maxRuns !== initialConfig.maxRuns));
  const isConsoleProgressChanged = consoleProgress !== initialConfig.consoleProgress;
  const isOpenAutomaticallyChanged = openAutomatically !== initialConfig.openAutomatically;

  const totalChangedCount = [
    isOutputDirChanged,
    isProjectNameChanged,
    isTestRunNameChanged,
    isThemeChanged,
    isDarkModeChanged,
    isSingleSummaryFileChanged,
    isMinimalReportChanged,
    isHistoryModeChanged,
    isConsoleProgressChanged,
    isOpenAutomaticallyChanged,
  ].filter(Boolean).length;

  // Segmented control sliding indicator state
  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const tabButtonsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const [tabIndicator, setTabIndicator] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    opacity: number;
  }>({ left: 0, top: 0, width: 0, height: 0, opacity: 0 });

  useEffect(() => {
    if (!isOpen) return;
    const updateIndicator = () => {
      const container = tabsContainerRef.current;
      const activeButton = tabButtonsRef.current[format];
      if (!container || !activeButton) return;

      const containerRect = container.getBoundingClientRect();
      const activeRect = activeButton.getBoundingClientRect();

      setTabIndicator({
        left: activeRect.left - containerRect.left - container.clientLeft,
        top: activeRect.top - containerRect.top - container.clientTop,
        width: activeRect.width,
        height: activeRect.height,
        opacity: 1,
      });
    };

    updateIndicator();
    const timer = setTimeout(updateIndicator, 50);
    window.addEventListener('resize', updateIndicator);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updateIndicator);
    };
  }, [format, isOpen]);

  // Generate resultant config lines, tagging each with isChanged
  const configLines = useMemo<ConfigLine[]>(() => {
    // Shared emit decisions (avoid re-declaring per format branch)
    const shouldEmitOutputDir =
      Boolean(activeConfig?.isCustomOutputDir) ||
      (outputDir && outputDir !== 'zen-report') ||
      isOutputDirChanged;
    const shouldEmitDarkMode =
      Boolean(activeConfig?.isCustomDarkMode) || darkMode !== 'system' || isDarkModeChanged;

    const lines: ConfigLine[] = [];

    const isTs = format === 'ts';
    const headerLines = isVitest
      ? isTs
        ? [
            "import { defineConfig } from 'vitest/config';",
            "import { ZenVitestReporter } from '@zen-reports/zen-reporter-vitest';",
            '',
            'export default defineConfig({',
            '  test: {',
            '    reporters: [',
            "      'default',",
            '      new ZenVitestReporter({',
          ]
        : [
            "const { defineConfig } = require('vitest/config');",
            "const { ZenVitestReporter } = require('@zen-reports/zen-reporter-vitest');",
            '',
            'module.exports = defineConfig({',
            '  test: {',
            '    reporters: [',
            "      'default',",
            '      new ZenVitestReporter({',
          ]
      : isTs
        ? [
            "import { defineConfig } from '@playwright/test';",
            '',
            'export default defineConfig({',
            '  reporter: [',
            '    [',
            "      '@zen-reports/zen-reporter-playwright',",
            '      {',
          ]
        : [
            "const { defineConfig } = require('@playwright/test');",
            '',
            'module.exports = defineConfig({',
            '  reporter: [',
            '    [',
            "      '@zen-reports/zen-reporter-playwright',",
            '      {',
          ];

    const footerLines = isVitest
      ? ['      }),', '    ],', '  },', '});']
      : ['      },', '    ],', '  ],', '});'];

    // Header boilerplate
    for (const h of headerLines) {
      lines.push({ text: h, isChanged: false });
    }

    // Output dir (omit when default 'zen-report' unless user configured or modified it)
    if (shouldEmitOutputDir) {
      lines.push({
        text: `        outputDir: '${escapeSnippetString(outputDir || 'zen-report')}',`,
        isChanged: isOutputDirChanged,
      });
    }

    // Project Name
    if (projectName) {
      lines.push({
        text: `        projectName: '${escapeSnippetString(projectName)}',`,
        isChanged: isProjectNameChanged,
      });
    }

    // Test Run Name
    if (testRunName) {
      lines.push({
        text: `        testRunName: '${escapeSnippetString(testRunName)}',`,
        isChanged: isTestRunNameChanged,
      });
    }

    // Test Environment
    if (testEnvironment) {
      lines.push({
        text: `        testEnvironment: '${escapeSnippetString(testEnvironment)}',`,
        isChanged: isTestEnvironmentChanged,
      });
    }
    // Theme (Bamboo is default, explicit only when non-default or changed)
    if (theme && theme !== 'Bamboo') {
      lines.push({
        text: `        theme: '${theme}',`,
        isChanged: isThemeChanged,
      });
    }

    // Dark Mode (omit when default 'system' unless user explicitly configured or modified it)
    if (shouldEmitDarkMode) {
      if (darkMode === 'true') {
        lines.push({
          text: `        darkMode: true,`,
          isChanged: isDarkModeChanged,
        });
      } else if (darkMode === 'false') {
        lines.push({
          text: `        darkMode: false,`,
          isChanged: isDarkModeChanged,
        });
      } else {
        lines.push({
          text: `        darkMode: 'system',`,
          isChanged: isDarkModeChanged,
        });
      }
    }

    // Summary File
    if (singleSummaryFile) {
      lines.push({
        text: `        singleSummaryFile: true,`,
        isChanged: isSingleSummaryFileChanged,
      });
    }

    // Minimal Report
    if (minimalReport) {
      lines.push({
        text: `        minimalReport: true,`,
        isChanged: isMinimalReportChanged,
      });
    }

    // History
    if (historyMode === 'remote') {
      const remote = buildRemoteHistoryConfig({
        projectId,
        runId,
        fallbackToLocal,
        timeoutMs,
        uploadTimeoutMs,
        maxAttachmentSizeMib,
      });
      lines.push({ text: `        history: {`, isChanged: isHistoryModeChanged });
      lines.push({ text: `          mode: 'remote',`, isChanged: isHistoryModeChanged });
      lines.push({
        text: `          // TODO: Set ${REMOTE_ENV.serverUrl} to your server URL`,
        isChanged: isHistoryModeChanged,
      });
      lines.push({
        text: `          serverUrl: process.env.${REMOTE_ENV.serverUrl},`,
        isChanged: isHistoryModeChanged,
      });
      lines.push({
        text: `          // TODO: Set ${REMOTE_ENV.apiKey} to your API key`,
        isChanged: isHistoryModeChanged,
      });
      lines.push({
        text: `          apiKey: process.env.${REMOTE_ENV.apiKey},`,
        isChanged: isHistoryModeChanged,
      });
      lines.push({
        text: `          // Must match your API key's project scope`,
        isChanged: isHistoryModeChanged,
      });
      if (remote.projectId.length > 0) {
        lines.push({
          text: `          projectId: '${escapeSnippetString(remote.projectId)}',`,
          isChanged: isHistoryModeChanged,
        });
      } else {
        lines.push({
          text: `          // TODO: Set ${REMOTE_ENV.projectId} to your project ID`,
          isChanged: isHistoryModeChanged,
        });
        lines.push({
          text: `          projectId: process.env.${REMOTE_ENV.projectId},`,
          isChanged: isHistoryModeChanged,
        });
      }
      if (remote.emitRunId) {
        lines.push({
          text: `          runId: '${escapeSnippetString(remote.runId)}',`,
          isChanged: isHistoryModeChanged,
        });
      }
      if (remote.emitFallbackToLocal) {
        lines.push({
          text: `          fallbackToLocal: false,`,
          isChanged: isHistoryModeChanged,
        });
      }
      if (remote.emitTimeoutMs) {
        lines.push({
          text: `          timeoutMs: ${remote.timeoutMs},`,
          isChanged: isHistoryModeChanged,
        });
      }
      if (remote.emitUploadTimeoutMs) {
        lines.push({
          text: `          uploadTimeoutMs: ${remote.uploadTimeoutMs},`,
          isChanged: isHistoryModeChanged,
        });
      }
      if (remote.emitMaxAttachmentSizeBytes) {
        lines.push({
          text: `          maxAttachmentSizeBytes: ${remote.maxAttachmentSizeBytes},`,
          isChanged: isHistoryModeChanged,
        });
      }
      lines.push({ text: `        },`, isChanged: isHistoryModeChanged });
    } else if (historyMode === 'disabled') {
      lines.push({
        text: `        enableHistory: false,`,
        isChanged: isHistoryModeChanged,
      });
    } else if (historyMode === 'enabled') {
      const localHistory = buildLocalHistoryConfig(dbFilename, windowSize, maxRuns, projectId);

      if (localHistory.hasCustom) {
        lines.push({ text: `        history: {`, isChanged: isHistoryModeChanged });
        lines.push({ text: `          mode: 'local',`, isChanged: isHistoryModeChanged });
        if (localHistory.projectId.length > 0) {
          lines.push({
            text: `          projectId: '${escapeSnippetString(localHistory.projectId)}',`,
            isChanged: isHistoryModeChanged,
          });
        }
        lines.push({
          text: `          dbFilename: '${escapeSnippetString(localHistory.dbFilename)}',`,
          isChanged: isHistoryModeChanged,
        });
        lines.push({
          text: `          maxRuns: ${localHistory.maxRuns},`,
          isChanged: isHistoryModeChanged,
        });
        lines.push({
          text: `          windowSize: ${localHistory.windowSize},`,
          isChanged: isHistoryModeChanged,
        });
        lines.push({ text: `        },`, isChanged: isHistoryModeChanged });
      } else {
        lines.push({
          text: `        enableHistory: true,`,
          isChanged: isHistoryModeChanged,
        });
      }
    }

    // Console Progress
    if (consoleProgress === 'false') {
      lines.push({
        text: `        consoleProgress: false,`,
        isChanged: isConsoleProgressChanged,
      });
    } else if (consoleProgress !== 'auto') {
      lines.push({
        text: `        consoleProgress: '${consoleProgress}',`,
        isChanged: isConsoleProgressChanged,
      });
    }

    // Auto open
    if (openAutomatically !== 'never') {
      lines.push({
        text: `        openAutomatically: '${openAutomatically}',`,
        isChanged: isOpenAutomaticallyChanged,
      });
    }

    // Footer boilerplate
    for (const f of footerLines) {
      lines.push({ text: f, isChanged: false });
    }

    return lines;
  }, [
    isVitest,
    format,
    activeConfig,
    outputDir,
    projectName,
    testRunName,
    testEnvironment,
    theme,
    darkMode,
    singleSummaryFile,
    minimalReport,
    historyMode,
    consoleProgress,
    openAutomatically,
    projectId,
    runId,
    fallbackToLocal,
    timeoutMs,
    uploadTimeoutMs,
    maxAttachmentSizeMib,
    dbFilename,
    windowSize,
    maxRuns,
    isOutputDirChanged,
    isProjectNameChanged,
    isTestRunNameChanged,
    isTestEnvironmentChanged,
    isThemeChanged,
    isDarkModeChanged,
    isSingleSummaryFileChanged,
    isMinimalReportChanged,
    isHistoryModeChanged,
    isConsoleProgressChanged,
    isOpenAutomaticallyChanged,
  ]);

  // Clean code string for clipboard copy
  const cleanCode = useMemo(() => {
    return configLines.map((l) => l.text).join('\n') + '\n';
  }, [configLines]);

  const targetFileName =
    format === 'ts'
      ? isVitest
        ? 'vitest.config.ts'
        : 'playwright.config.ts'
      : isVitest
        ? 'vitest.config.js'
        : 'playwright.config.js';
  const handleCopy = () => {
    copyToClipboard(cleanCode).then((success) => {
      if (success) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    });
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <svg
            className="size-5 shrink-0 text-accent-blue"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.75}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d={GEAR_ICON_PATH} />
            <circle cx="12" cy="12" r="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="text-base font-bold text-text-ink dark:text-text-on-primary">
            {isVitest ? 'Vitest' : 'Playwright'} Config Generator
          </span>
        </div>
      }
      subtitle={
        totalChangedCount > 0 ? (
          <span className="font-medium text-accent-blue">
            {totalChangedCount} setting{totalChangedCount > 1 ? 's' : ''} modified from active
            configuration (highlighted in preview)
          </span>
        ) : (
          `Customize Zen Reports options and copy the configuration directly into your ${targetFileName}`
        )
      }
      headerActions={
        <div className="flex items-center gap-2 select-none">
          {totalChangedCount > 0 ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-blue/30 bg-accent-blue/15 px-2.5 py-0.5 text-[11px] font-medium text-accent-blue">
                <span className="size-1.5 animate-pulse rounded-full bg-accent-blue" />
                <span>Modified configuration</span>
              </span>
              <button
                type="button"
                onClick={handleResetAll}
                className="cursor-pointer rounded border border-accent-blue/20 bg-accent-blue/10 px-2.5 py-1 text-xs font-semibold text-accent-blue transition-colors hover:underline"
              >
                Reset all
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border-default/70 bg-surface-200/50 px-2.5 py-0.5 text-[11px] font-medium text-text-body-mid dark:bg-surface-950 dark:text-text-muted">
              <span className="size-1.5 rounded-full bg-success-500" />
              <span>
                {configSource === 'zen-config-file'
                  ? 'Config file'
                  : configSource === 'run'
                    ? 'Run configuration'
                    : 'Default configuration'}
              </span>
            </span>
          )}
        </div>
      }
      maxWidthClass="max-w-5xl lg:max-w-6xl"
      maxHeightClass="max-h-[95vh]"
    >
      <div className="flex h-full min-h-0 flex-col gap-5 lg:flex-row">
        {/* Left column: Visual Form Controls */}
        <div className="w-full shrink-0 space-y-2 text-xs lg:w-[48%]">
          {/* General Settings */}
          <div className="space-y-2 rounded-lg border border-border-default/80 bg-surface-50/50 p-2.5 dark:bg-surface-100/40">
            <h4 className="text-[10px] font-bold tracking-wider text-text-ink uppercase dark:text-text-on-primary">
              General Settings
            </h4>

            {/* General Settings: 2 x 2 grid (Output Directory + Project Name / Test Run Name + Test Environment) */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
                  <span>Output Directory</span>
                  {!activeConfig?.isCustomOutputDir &&
                    !isOutputDirChanged &&
                    outputDir === 'zen-report' && (
                      <span className="text-[10px] font-normal text-text-muted">
                        (Using default)
                      </span>
                    )}
                  {isOutputDirChanged && <ModifiedDot />}
                </label>
                <input
                  type="text"
                  value={outputDir}
                  onChange={(e) => setOutputDir(e.target.value)}
                  placeholder="zen-report"
                  className={`w-full rounded-md border bg-canvas px-2.5 py-1 text-xs text-text-ink transition-colors focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary ${
                    isOutputDirChanged
                      ? 'border-accent-blue ring-1 ring-accent-blue/30'
                      : 'border-border-default'
                  }`}
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
                  <span>Project Name</span>
                  {isProjectNameChanged && <ModifiedDot />}
                </label>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="My E2E Project"
                  className={`w-full rounded-md border bg-canvas px-2.5 py-1 text-xs text-text-ink transition-colors focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary ${
                    isProjectNameChanged
                      ? 'border-accent-blue ring-1 ring-accent-blue/30'
                      : 'border-border-default'
                  }`}
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
                  <span>Test Run Name</span>
                  {isTestRunNameChanged && <ModifiedDot />}
                </label>
                <input
                  type="text"
                  value={testRunName}
                  onChange={(e) => setTestRunName(e.target.value)}
                  placeholder="Nightly Build #{N}"
                  className={`w-full rounded-md border bg-canvas px-2.5 py-1 text-xs text-text-ink transition-colors focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary ${
                    isTestRunNameChanged
                      ? 'border-accent-blue ring-1 ring-accent-blue/30'
                      : 'border-border-default'
                  }`}
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
                  <span>Test Environment</span>
                  {testEnvironment === '' && (
                    <span className="text-[10px] font-normal text-text-muted">
                      (Not configured)
                    </span>
                  )}
                  {isTestEnvironmentChanged && <ModifiedDot />}
                </label>
                <input
                  type="text"
                  value={testEnvironment}
                  onChange={(e) => setTestEnvironment(e.target.value)}
                  placeholder="e.g. staging"
                  className={`w-full rounded-md border bg-canvas px-2.5 py-1 text-xs text-text-ink transition-colors focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary ${
                    isTestEnvironmentChanged
                      ? 'border-accent-blue ring-1 ring-accent-blue/30'
                      : 'border-border-default'
                  }`}
                />
              </div>
            </div>
          </div>

          {/* Theme & Display Options */}
          <div className="space-y-2 rounded-lg border border-border-default/80 bg-surface-50/50 p-2.5 dark:bg-surface-100/40">
            <h4 className="text-[10px] font-bold tracking-wider text-text-ink uppercase dark:text-text-on-primary">
              Theme & Presentation
            </h4>

            <div className="grid grid-cols-2 gap-2.5">
              {/* Theme */}
              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
                  <span>Theme</span>
                  {!activeConfig?.isCustomTheme && !isThemeChanged && theme === 'Bamboo' && (
                    <span className="text-[10px] font-normal text-text-muted">(Using default)</span>
                  )}
                  {isThemeChanged && <ModifiedDot />}
                </label>
                <DropdownSelect
                  value={theme}
                  onChange={setTheme}
                  options={THEME_OPTIONS}
                  isChanged={isThemeChanged}
                  ariaLabel="Theme"
                  menuClassName="min-w-full w-max"
                />
              </div>

              {/* Dark Mode */}
              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
                  <span>Dark Mode State</span>
                  {!activeConfig?.isCustomDarkMode &&
                    !isDarkModeChanged &&
                    darkMode === 'system' && (
                      <span className="text-[10px] font-normal text-text-muted">
                        (Using default)
                      </span>
                    )}
                  {isDarkModeChanged && <ModifiedDot />}
                </label>
                <DropdownSelect
                  value={darkMode}
                  onChange={setDarkMode}
                  options={DARK_MODE_OPTIONS}
                  isChanged={isDarkModeChanged}
                  ariaLabel="Dark mode state"
                  menuClassName="min-w-full w-max"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              {/* Single Summary File */}
              <div className="flex items-center gap-2 select-none">
                <input
                  type="checkbox"
                  id="cfg-summary-html"
                  checked={singleSummaryFile}
                  onChange={(e) => setSingleSummaryFile(e.target.checked)}
                  className="cursor-pointer rounded border-border-default text-accent-blue focus:ring-accent-blue"
                />
                <label
                  htmlFor="cfg-summary-html"
                  className="flex cursor-pointer items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary"
                >
                  <span>
                    Standalone <code className="text-accent-blue">summary.html</code>
                  </span>
                  {isSingleSummaryFileChanged && <ModifiedDot />}
                </label>
                <InfoTooltip
                  text="Generates an independent, self-contained single summary.html file with test results summary embedded, ideal for CI/CD artifacts or email attachments."
                  position="top"
                />
              </div>

              {/* Minimal Report */}
              <div className="flex items-center gap-2 select-none">
                <input
                  type="checkbox"
                  id="cfg-minimal-report"
                  checked={minimalReport}
                  onChange={(e) => setMinimalReport(e.target.checked)}
                  className="cursor-pointer rounded border-border-default text-accent-blue focus:ring-accent-blue"
                />
                <label
                  htmlFor="cfg-minimal-report"
                  className="flex cursor-pointer items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary"
                >
                  <span>Minimal Report</span>
                  {isMinimalReportChanged && <ModifiedDot />}
                </label>
                <InfoTooltip
                  text="Completely disables run history tracking, and produces a lightweight report output, hiding heavy analytical and historical trend views for ultra-fast load times. Use it when you don't need historical data."
                  position="top"
                  isLast
                />
              </div>
            </div>
          </div>

          {/* Execution */}
          <div className="space-y-2 rounded-lg border border-border-default/80 bg-surface-50/50 p-2.5 dark:bg-surface-100/40">
            <h4 className="text-[10px] font-bold tracking-wider text-text-ink uppercase dark:text-text-on-primary">
              Execution
            </h4>
            <div className="grid grid-cols-2 gap-2.5">
              {/* Console Progress */}
              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
                  <span>Console Progress</span>
                  {!isConsoleProgressChanged && consoleProgress === 'auto' && (
                    <span className="text-[10px] font-normal text-text-muted">(Using default)</span>
                  )}
                  {isConsoleProgressChanged && <ModifiedDot />}
                </label>
                <DropdownSelect
                  value={consoleProgress}
                  onChange={setConsoleProgress}
                  options={CONSOLE_PROGRESS_OPTIONS}
                  isChanged={isConsoleProgressChanged}
                  ariaLabel="Console progress"
                  menuClassName="min-w-full w-max"
                />
              </div>

              {/* Open Automatically */}
              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
                  <span>Auto-Open Report</span>
                  {!isOpenAutomaticallyChanged && openAutomatically === 'never' && (
                    <span className="text-[10px] font-normal text-text-muted">(Using default)</span>
                  )}
                  {isOpenAutomaticallyChanged && <ModifiedDot />}
                </label>
                <DropdownSelect
                  value={openAutomatically}
                  onChange={setOpenAutomatically}
                  options={AUTO_OPEN_OPTIONS}
                  isChanged={isOpenAutomaticallyChanged}
                  ariaLabel="Auto-open report"
                  menuClassName="min-w-full w-max"
                />
              </div>
            </div>
          </div>

          {/* History */}
          <ConfigGeneratorHistorySection
            historyMode={historyMode}
            setHistoryMode={setHistoryMode}
            isHistoryModeChanged={isHistoryModeChanged}
            projectId={projectId}
            setProjectId={setProjectId}
            runId={runId}
            setRunId={setRunId}
            fallbackToLocal={fallbackToLocal}
            setFallbackToLocal={setFallbackToLocal}
            timeoutMs={timeoutMs}
            setTimeoutMs={setTimeoutMs}
            uploadTimeoutMs={uploadTimeoutMs}
            setUploadTimeoutMs={setUploadTimeoutMs}
            maxAttachmentSizeMib={maxAttachmentSizeMib}
            setMaxAttachmentSizeMib={setMaxAttachmentSizeMib}
            dbFilename={dbFilename}
            setDbFilename={setDbFilename}
            windowSize={windowSize}
            setWindowSize={setWindowSize}
            maxRuns={maxRuns}
            setMaxRuns={setMaxRuns}
            isHistoryDetailsOpen={isHistoryDetailsOpen}
            setIsHistoryDetailsOpen={setIsHistoryDetailsOpen}
            initialConfig={initialConfig}
          />
        </div>

        {/* Right column: Resultant Code Preview */}
        <ConfigGeneratorPreview
          format={format}
          setFormat={setFormat}
          isVitest={isVitest}
          copied={copied}
          handleCopy={handleCopy}
          configLines={configLines}
          tabsContainerRef={tabsContainerRef}
          tabButtonsRef={tabButtonsRef}
          tabIndicator={tabIndicator}
        />
      </div>
    </BaseModal>
  );
}
