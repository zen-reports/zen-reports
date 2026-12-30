import {
  DEFAULT_ATTACHMENT_UPLOAD_TIMEOUT_MS,
  DEFAULT_MAX_ATTACHMENT_SIZE_BYTES,
  DEFAULT_REMOTE_TIMEOUT_MS,
} from '@zen-reports/zen-core/browser';
import type { HistoryConfig, ThemeMode, ThemeName } from '@zen-reports/zen-core/browser';

export interface ConfigGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  runner?: 'playwright' | 'vitest';
  /**
   * Source of the active configuration values: the loaded run's resolved config, the project
   * Zen config file (`zen.config.ts`/`.js`) fallback, or built-in
   * defaults when neither is available.
   */
  configSource?: 'run' | 'zen-config-file';
  activeConfig?: {
    outputDir?: string;
    isCustomOutputDir?: boolean;
    projectName?: string;
    testRunName?: string;
    testEnvironment?: string;
    theme?: ThemeMode | ThemeName;
    isCustomTheme?: boolean;
    darkMode?: 'system' | 'light' | 'dark' | boolean;
    isCustomDarkMode?: boolean;
    singleSummaryFile?: boolean;
    minimalReport?: boolean;
    enableHistory?: 'auto' | boolean;
    history?: HistoryConfig;
    consoleProgress?: 'auto' | 'line' | 'dot' | boolean;
    openAutomatically?: 'always' | 'never' | 'on-failure-only';
  };
}

export const GEAR_ICON_PATH =
  'M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.332.184.735.2 1.08.047l1.196-.532a1.125 1.125 0 011.396.346l1.296 2.245a1.125 1.125 0 01-.286 1.411l-1.02.825a1.125 1.125 0 00-.41 1.047c.074.394.074.8 0 1.194a1.125 1.125 0 00.41 1.047l1.02.825c.394.318.52.85.286 1.411l-1.296 2.245a1.125 1.125 0 01-1.396.346l-1.196-.532a1.125 1.125 0 00-1.08.047c-.332.184-.582.496-.645.87l-.213 1.281c-.09.542-.56.94-1.11.94h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281a1.125 1.125 0 00-.645-.87 1.125 1.125 0 00-1.08-.047l-1.196.532a1.125 1.125 0 01-1.396-.346l-1.296-2.245a1.125 1.125 0 01.286-1.411l1.02-.825a1.125 1.125 0 00.41-1.047 7.15 7.15 0 010-1.194 1.125 1.125 0 00-.41-1.047l-1.02-.825a1.125 1.125 0 01-.286-1.411l1.296-2.245a1.125 1.125 0 011.396-.346l1.196.532c.345.153.748.137 1.08-.047.332-.184.582-.496.645-.87l.213-1.281z';

/** Environment variable names referenced by the remote-history connection settings. */
export const REMOTE_ENV = {
  serverUrl: 'ZEN_SERVER_URL',
  apiKey: 'ZEN_SERVER_API_KEY',
  projectId: 'ZEN_PROJECT_ID',
} as const;

/** Default remote-history request timeout in milliseconds (ingestion POST and reads). */
export const REMOTE_TIMEOUT_DEFAULT_MS = DEFAULT_REMOTE_TIMEOUT_MS;

/** Default attachment-upload timeout in milliseconds; the store enforces at least this bound. */
export const REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS = DEFAULT_ATTACHMENT_UPLOAD_TIMEOUT_MS;

/** Default maximum attachment size in MiB, checked before a presigned upload is requested. */
export const REMOTE_MAX_ATTACHMENT_DEFAULT_MIB = DEFAULT_MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024);

/**
 * Formats a byte limit as a concise MiB string for form input display.
 *
 * @param bytes - Attachment size limit in bytes.
 * @returns Integer string for whole-MiB values, rounded decimal (up to 2 places, or 2 significant
 *   digits for sub-0.01 MiB values) otherwise.
 */
export function formatMaxAttachmentSizeMib(bytes: number): string {
  const mib = bytes / (1024 * 1024);
  if (Number.isInteger(mib)) return String(mib);
  if (mib >= 0.01) return String(Number(mib.toFixed(2)));
  return String(Number(mib.toPrecision(2)));
}

export interface ConfigLine {
  text: string;
  isChanged: boolean;
}

/** Snapshot of the modal's editable configuration state, seeded from the active report or the project Zen config fallback. */
export interface ConfigState {
  outputDir: string;
  projectName: string;
  testRunName: string;
  testEnvironment: string;
  theme: 'Bamboo' | 'Lotus' | 'Oasis';
  darkMode: 'system' | 'true' | 'false';
  singleSummaryFile: boolean;
  minimalReport: boolean;
  historyMode: 'auto' | 'enabled' | 'disabled' | 'remote';
  consoleProgress: 'auto' | 'line' | 'dot' | 'false';
  openAutomatically: 'never' | 'always' | 'on-failure-only';
  projectId: string;
  runId: string;
  fallbackToLocal: boolean;
  timeoutMs: string;
  uploadTimeoutMs: string;
  maxAttachmentSizeMib: string;
  dbFilename: string;
  windowSize: string;
  maxRuns: string;
}

/**
 * Renders a small blue indicator dot for settings changed from initial baseline values.
 *
 * @returns Indicator dot JSX element.
 */
export function ModifiedDot() {
  return (
    <span
      className="inline-block size-1.5 shrink-0 rounded-full bg-accent-blue"
      title="Modified from active configuration"
    />
  );
}

/**
 * Parses a numeric input string, returning the fallback when the value is empty or not a valid number.
 *
 * @param value - Numeric input string from a form field.
 * @param fallback - Value to use when the input is empty or invalid.
 * @returns Parsed number, or the fallback.
 */
export function parseNumberOrDefault(value: string, fallback: number): number {
  const parsed = Number(value);
  return value && !Number.isNaN(parsed) ? parsed : fallback;
}

/**
 * Parses a numeric input string, returning the fallback unless the value is a finite number
 * greater than zero. Guards generated snippets against values the runtime rejects (zero,
 * negative, or non-finite).
 *
 * @param value - Numeric input string from a form field.
 * @param fallback - Value to use when the input is not a positive finite number.
 * @returns Parsed positive number, or the fallback.
 */
export function parsePositiveNumberOrDefault(value: string, fallback: number): number {
  const parsed = Number(value);
  return value.trim() !== '' && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Escapes backslashes, single quotes, and line breaks so a user-supplied string can be embedded safely inside
 * a single-quoted string literal in a generated configuration snippet.
 *
 * @param value - Raw user-supplied string (text field or history identifier).
 * @returns The escaped string, safe to wrap in single quotes.
 */
export function escapeSnippetString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

/** Resolved remote-history option values plus per-field flags for whether each deviates from its default. */
export interface RemoteHistoryConfigResult {
  projectId: string;
  runId: string;
  fallbackToLocal: boolean;
  timeoutMs: number;
  uploadTimeoutMs: number;
  maxAttachmentSizeBytes: number;
  emitRunId: boolean;
  emitFallbackToLocal: boolean;
  emitTimeoutMs: boolean;
  emitUploadTimeoutMs: boolean;
  emitMaxAttachmentSizeBytes: boolean;
}

/**
 * Resolves remote-history option values from modal state, converting the attachment size from
 * MiB to bytes and flagging which fields deviate from their defaults so the preview can omit them.
 *
 * @param input - Remote history field values: projectId, runId, fallbackToLocal, timeoutMs,
 *   uploadTimeoutMs, and maxAttachmentSizeMib (all strings except fallbackToLocal).
 * @returns Resolved numeric values (size in bytes) plus emit flags for the optional fields.
 */
export function buildRemoteHistoryConfig(input: {
  projectId: string;
  runId: string;
  fallbackToLocal: boolean;
  timeoutMs: string;
  uploadTimeoutMs: string;
  maxAttachmentSizeMib: string;
}): RemoteHistoryConfigResult {
  const timeoutMs = parsePositiveNumberOrDefault(input.timeoutMs, REMOTE_TIMEOUT_DEFAULT_MS);
  const uploadTimeoutMs = parsePositiveNumberOrDefault(
    input.uploadTimeoutMs,
    REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS
  );
  const maxAttachmentSizeMib = parsePositiveNumberOrDefault(
    input.maxAttachmentSizeMib,
    REMOTE_MAX_ATTACHMENT_DEFAULT_MIB
  );
  return {
    projectId: input.projectId.trim(),
    runId: input.runId.trim(),
    fallbackToLocal: input.fallbackToLocal,
    timeoutMs,
    uploadTimeoutMs,
    maxAttachmentSizeBytes: Math.round(maxAttachmentSizeMib * 1024 * 1024),
    emitRunId: input.runId.trim().length > 0,
    emitFallbackToLocal: !input.fallbackToLocal,
    emitTimeoutMs: timeoutMs !== REMOTE_TIMEOUT_DEFAULT_MS,
    emitUploadTimeoutMs: uploadTimeoutMs !== REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS,
    emitMaxAttachmentSizeBytes: maxAttachmentSizeMib !== REMOTE_MAX_ATTACHMENT_DEFAULT_MIB,
  };
}

/**
 * Resolves effective local history settings and flags whether any deviate from defaults.
 *
 * @param dbFilename - Candidate database filename.
 * @param windowSize - Candidate report window size (string from form input).
 * @param maxRuns - Candidate retention limit (string from form input).
 * @param projectId - Optional local project identifier used to group and scope history runs.
 * @returns Resolved local history config plus a `hasCustom` flag.
 */
export function buildLocalHistoryConfig(
  dbFilename: string,
  windowSize: string,
  maxRuns: string,
  projectId = ''
): {
  hasCustom: boolean;
  mode: 'local';
  projectId: string;
  dbFilename: string;
  maxRuns: number;
  windowSize: number;
} {
  const resolvedProjectId = projectId.trim();
  const resolvedDbFilename = dbFilename || 'history.db';
  const resolvedMaxRuns = parseNumberOrDefault(maxRuns, 1000);
  const resolvedWindowSize = parseNumberOrDefault(windowSize, 50);
  return {
    hasCustom:
      resolvedProjectId.length > 0 ||
      resolvedDbFilename !== 'history.db' ||
      resolvedMaxRuns !== 1000 ||
      resolvedWindowSize !== 50,
    mode: 'local',
    projectId: resolvedProjectId,
    dbFilename: resolvedDbFilename,
    maxRuns: resolvedMaxRuns,
    windowSize: resolvedWindowSize,
  };
}
