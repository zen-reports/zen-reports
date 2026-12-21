import InfoTooltip from '../shared/InfoTooltip';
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

/** Environment variable names referenced by the remote-history connection fields. */
export const REMOTE_ENV = {
  serverUrl: 'ZEN_SERVER_URL',
  apiKey: 'ZEN_SERVER_API_KEY',
  projectId: 'ZEN_PROJECT_ID',
} as const;

/** Shared styling for the read-only environment-variable reference inputs. */
const ENV_VAR_INPUT_CLASS =
  'w-full cursor-default rounded-md border border-border-default bg-surface-100/70 px-2.5 py-1 font-mono text-xs text-text-muted focus:outline-hidden dark:bg-surface-100/40';

/** Props for the read-only environment-variable reference field shown in remote history mode. */
interface EnvVarFieldProps {
  label: string;
  envVar: string;
  tooltip?: string;
}

/**
 * Renders a read-only field displaying an environment-variable reference
 * (e.g. `process.env.ZEN_SERVER_URL`) for the remote-history connection settings.
 *
 * @param label - Field label rendered above the input.
 * @param envVar - Environment variable name, without the `process.env.` prefix.
 * @param tooltip - Optional info-tooltip text; defaults to a short note that names the variable.
 * @returns The rendered field element.
 */
export function EnvVarField({ label, envVar, tooltip }: EnvVarFieldProps) {
  return (
    <div>
      <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
        <span>{label}</span>
        <span className="text-[10px] font-normal text-amber-500/90">(Required)</span>
        <InfoTooltip text={tooltip ?? `Uses process.env.${envVar}`} position="top" />
      </label>
      <input
        type="text"
        readOnly
        value={`process.env.${envVar}`}
        aria-label={`process.env.${envVar}`}
        className={ENV_VAR_INPUT_CLASS}
      />
    </div>
  );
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
  runId: string;
  fallbackToLocal: boolean;
  timeoutMs: string;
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
 * Resolves effective local history settings and flags whether any deviate from defaults.
 *
 * @param dbFilename - Candidate database filename.
 * @param windowSize - Candidate report window size (string from form input).
 * @param maxRuns - Candidate retention limit (string from form input).
 * @returns Resolved local history config plus a `hasCustom` flag.
 */
export function buildLocalHistoryConfig(
  dbFilename: string,
  windowSize: string,
  maxRuns: string
): { hasCustom: boolean; mode: 'local'; dbFilename: string; maxRuns: number; windowSize: number } {
  const resolvedDbFilename = dbFilename || 'history.db';
  const resolvedMaxRuns = parseNumberOrDefault(maxRuns, 1000);
  const resolvedWindowSize = parseNumberOrDefault(windowSize, 50);
  return {
    hasCustom:
      resolvedDbFilename !== 'history.db' || resolvedMaxRuns !== 1000 || resolvedWindowSize !== 50,
    mode: 'local',
    dbFilename: resolvedDbFilename,
    maxRuns: resolvedMaxRuns,
    windowSize: resolvedWindowSize,
  };
}
