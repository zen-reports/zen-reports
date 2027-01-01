import {
  DEFAULT_TEST_ENVIRONMENT,
  normalizeTheme,
  parseDarkMode,
  resolveErrorLogEnabled,
} from '@zen-reports/zen-core';
import type { HistoryConfig } from '@zen-reports/zen-core';
import { detectPackageManager } from '../packageManager.js';
import { findClosestConfigKey, KNOWN_CONFIG_KEYS, RUNNER_INTERNAL_KEYS } from './configKeys.js';
import { resolveCoverageOptions } from './coverageOptions.js';
import { resolveExecutorInfo } from './executor.js';
import { resolveHistoryOptions } from './historyOptions.js';
import { loadZenConfig } from './loadZenConfig.js';
import { deriveProjectName } from './projectName.js';
import { resolveOutputDir } from './outputDir.js';
import { resolveRunNumber } from './runNumber.js';
import type { ReporterConfig } from './types.js';

export type { ReporterConfig } from './types.js';

/**
 * Resolves user options and defaults into a complete `ReporterConfig` object.
 *
 * Merges an optional Zen config file (`zen.config.ts`/`.js`, discovered from
 * `configDir`, walking up towards `cwd`, or replaced by an explicit
 * `ZEN_CONFIG_FILE`) with
 * inline options (inline values win field-by-field), then validates every key and
 * falls back to defaults with recorded warnings; fatal configuration errors
 * (e.g. remote history missing a required projectId) are recorded separately.
 * When `configErrors` is populated, `testRunName` (run number `1`) and the
 * `executorName` / `executorEmail` fields are placeholders because callers are
 * expected to abort before running tests.
 *
 * @param inlineConfig - Options passed inline in the runner reporter configuration.
 * @param cwd - Current working directory (defaults to process.cwd()).
 * @param configDir - Directory of the test runner config file; probed for a Zen config file (defaults to no discovery).
 * @returns Fully resolved reporter configuration.
 */
export function resolveConfig(
  inlineConfig?: Record<string, unknown>,
  cwd: string = process.cwd(),
  configDir?: string
): ReporterConfig {
  const configWarnings: string[] = [];
  const configErrors: string[] = [];
  const rawConfig: Record<string, unknown> = {
    ...(configDir ? loadZenConfig(configDir, cwd) : {}),
    ...inlineConfig,
  };

  for (const key of Object.keys(rawConfig)) {
    if (RUNNER_INTERNAL_KEYS.has(key)) {
      continue;
    }
    if (!KNOWN_CONFIG_KEYS.has(key)) {
      const suggestion = findClosestConfigKey(key, KNOWN_CONFIG_KEYS);
      if (suggestion) {
        configWarnings.push(`Unknown configuration key "${key}". Did you mean "${suggestion}"?`);
      } else {
        configWarnings.push(`Unknown configuration key "${key}".`);
      }
    }
  }

  const outputDirResolution = resolveOutputDir(rawConfig.outputDir, cwd);
  configWarnings.push(...outputDirResolution.warnings);

  const packageManager = detectPackageManager(cwd);

  // Only probe the consumer's package.json/directory when no explicit projectName
  // was supplied, avoiding an unnecessary disk read on the explicit-name path.
  const derivedProjectName =
    rawConfig.projectName === undefined ? deriveProjectName(cwd) : undefined;
  let projectName = derivedProjectName ?? 'Test Automation Project';
  if (rawConfig.projectName !== undefined) {
    if (typeof rawConfig.projectName === 'string' && rawConfig.projectName.trim().length > 0) {
      projectName = rawConfig.projectName.trim();
    } else {
      projectName = 'Test Automation Project';
      configWarnings.push(
        `Invalid projectName "${String(rawConfig.projectName)}". Falling back to default "Test Automation Project".`
      );
    }
  } else if (derivedProjectName !== undefined) {
    configWarnings.push(
      `Info: Derived project name "${derivedProjectName}" from the consumer project (set projectName to override).`
    );
  }

  let rawTestRunName: string | undefined = undefined;
  let testRunNamePattern = 'Test Run #{N}';
  if (rawConfig.testRunName !== undefined) {
    if (typeof rawConfig.testRunName === 'string' && rawConfig.testRunName.trim().length > 0) {
      rawTestRunName = rawConfig.testRunName;
      testRunNamePattern = rawConfig.testRunName;
    } else {
      configWarnings.push(
        `Invalid testRunName "${String(rawConfig.testRunName)}". Falling back to default "Test Run #{N}".`
      );
    }
  }

  let singleSummaryFile = false;
  if (rawConfig.singleSummaryFile !== undefined) {
    if (typeof rawConfig.singleSummaryFile === 'boolean') {
      singleSummaryFile = rawConfig.singleSummaryFile;
    } else {
      configWarnings.push(
        `Invalid singleSummaryFile "${String(rawConfig.singleSummaryFile)}" (expected boolean). Falling back to false.`
      );
    }
  }

  let testEnvironment: string | undefined;
  if (rawConfig.testEnvironment !== undefined) {
    if (
      typeof rawConfig.testEnvironment === 'string' &&
      rawConfig.testEnvironment.trim().length > 0
    ) {
      testEnvironment = rawConfig.testEnvironment.trim();
    } else {
      configWarnings.push(
        `Invalid testEnvironment "${String(rawConfig.testEnvironment)}" (expected non-empty string). Falling back to default.`
      );
    }
  }
  const envTestEnvironment = process.env.ZEN_REPORT_ENV?.trim();
  const resolvedTestEnvironment = envTestEnvironment || testEnvironment || DEFAULT_TEST_ENVIRONMENT;

  let minimalReport = false;
  if (rawConfig.minimalReport !== undefined) {
    if (typeof rawConfig.minimalReport === 'boolean') {
      minimalReport = rawConfig.minimalReport;
    } else {
      configWarnings.push(
        `Invalid minimalReport "${String(rawConfig.minimalReport)}" (expected boolean). Falling back to false.`
      );
    }
  }

  let theme = 'Bamboo';
  if (rawConfig.theme != null) {
    const rawThemeStr = String(rawConfig.theme);
    const normalized = normalizeTheme(rawThemeStr);
    if (normalized) {
      theme = normalized;
    } else {
      configWarnings.push(
        `Unknown theme "${rawThemeStr}". Falling back to default "Bamboo" theme.`
      );
    }
  }

  let darkMode: 'system' | 'light' | 'dark' = 'system';
  if (rawConfig.darkMode !== undefined) {
    const rawDark = rawConfig.darkMode;
    if (
      rawDark === true ||
      rawDark === false ||
      rawDark === 'system' ||
      rawDark === 'light' ||
      rawDark === 'dark'
    ) {
      darkMode = parseDarkMode(rawDark);
    } else {
      configWarnings.push(
        `Unknown darkMode "${String(rawDark)}". Falling back to default "system".`
      );
      darkMode = 'system';
    }
  }

  const historyResolution = resolveHistoryOptions(rawConfig.history);
  const history: HistoryConfig | undefined = historyResolution.history;
  let enableHistory: 'auto' | boolean = historyResolution.enableHistory;
  configWarnings.push(...historyResolution.warnings);
  configErrors.push(...historyResolution.errors);

  const coverageResolution = resolveCoverageOptions(rawConfig.coverage, cwd);
  configWarnings.push(...coverageResolution.warnings);

  if (minimalReport) {
    enableHistory = false;
  } else if (rawConfig.enableHistory !== undefined && history === undefined) {
    if (typeof rawConfig.enableHistory === 'boolean') {
      enableHistory = rawConfig.enableHistory;
    } else if (rawConfig.enableHistory === 'auto') {
      enableHistory = 'auto';
    } else {
      configWarnings.push(
        `Unknown enableHistory "${String(rawConfig.enableHistory)}". Falling back to default "auto".`
      );
    }
  }

  let consoleProgress: 'auto' | 'line' | 'dot' | boolean = 'auto';

  if (rawConfig.consoleProgress !== undefined) {
    if (typeof rawConfig.consoleProgress === 'boolean') {
      consoleProgress = rawConfig.consoleProgress;
    } else if (
      rawConfig.consoleProgress === 'auto' ||
      rawConfig.consoleProgress === 'line' ||
      rawConfig.consoleProgress === 'dot'
    ) {
      consoleProgress = rawConfig.consoleProgress;
    } else {
      configWarnings.push(
        `Unknown consoleProgress "${String(rawConfig.consoleProgress)}". Falling back to default "auto".`
      );
    }
  }

  let openAutomatically: 'always' | 'never' | 'on-failure-only' = 'never';

  if (rawConfig.openAutomatically !== undefined) {
    if (
      rawConfig.openAutomatically === 'always' ||
      rawConfig.openAutomatically === 'never' ||
      rawConfig.openAutomatically === 'on-failure-only'
    ) {
      openAutomatically = rawConfig.openAutomatically;
    } else {
      configWarnings.push(
        `Unknown openAutomatically "${String(rawConfig.openAutomatically)}". Falling back to default "never".`
      );
    }
  }

  // Must stay after every configErrors.push(...) call.
  const hasFatalErrors = configErrors.length > 0 && enableHistory !== false;

  // Skip run-number and git-executor probes when fatal config errors will abort the run.
  const runNumber = hasFatalErrors
    ? 1
    : resolveRunNumber(cwd, outputDirResolution.outputDir, history);

  const testRunName = testRunNamePattern.replaceAll('{N}', String(runNumber));

  let systemNotices: string[] | undefined = undefined;
  if (Array.isArray(rawConfig.systemNotices)) {
    systemNotices = rawConfig.systemNotices.filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0
    );
  }

  const { executorName, executorEmail } = hasFatalErrors
    ? { executorName: undefined, executorEmail: undefined }
    : resolveExecutorInfo(cwd);

  return {
    outputDir: outputDirResolution.outputDir,
    isCustomOutputDir: outputDirResolution.isCustomOutputDir,
    packageManager,
    projectName,
    testRunName,
    testEnvironment: resolvedTestEnvironment,
    rawTestRunName,
    executorName,
    executorEmail,
    singleSummaryFile,
    theme,
    isCustomTheme: rawConfig.theme != null && theme !== 'Bamboo',
    darkMode,
    isCustomDarkMode: rawConfig.darkMode != null && darkMode !== 'system',
    enableHistory,
    history,
    minimalReport,
    consoleProgress,
    openAutomatically,
    configWarnings: configWarnings.length > 0 ? configWarnings : undefined,
    // Remote-history config errors are only fatal when history ingestion will
    // run; a disabled enableHistory (e.g. minimalReport) makes them moot.
    configErrors: hasFatalErrors ? configErrors : undefined,
    systemNotices: systemNotices && systemNotices.length > 0 ? systemNotices : undefined,
    errorLog: resolveErrorLogEnabled(
      typeof rawConfig.errorLog === 'boolean' ? rawConfig.errorLog : undefined
    ),
    ...(coverageResolution.coverage ? { coverage: coverageResolution.coverage } : {}),
  };
}
