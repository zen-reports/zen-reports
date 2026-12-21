import type { HistoryConfig } from '@zen-reports/zen-core';

/**
 * Result of resolving the raw `history` reporter option.
 */
export interface HistoryResolution {
  /** Normalized history configuration, or `undefined` when unset/invalid. */
  history?: HistoryConfig;
  /** Whether history ingestion is enabled ('auto' defers to runner defaults). */
  enableHistory: 'auto' | boolean;
  /** Advisory warnings emitted while resolving the value. */
  warnings: string[];
  /** Fatal errors that make remote history ingestion impossible. */
  errors: string[];
}

/**
 * Shared advisory for local history without an explicit project id: a deterministic
 * id is derived from the project name, but setting an explicit id prevents history
 * from splitting if the repository or package is renamed.
 */
const PROJECT_ID_ADVISORY =
  'Info: No explicit project id is configured (set "history.projectId" or the ZEN_PROJECT_ID environment variable). A deterministic project id will be derived from the project name; setting an explicit project id is recommended so renaming the repository or package does not split history.';

/**
 * Checks whether an explicit project id was configured in the history object
 * or via the `ZEN_PROJECT_ID` environment variable.
 *
 * @param histObj - Raw history config object being validated.
 * @returns {boolean} True when an explicit project id is available.
 */
function hasExplicitProjectId(histObj: Record<string, unknown>): boolean {
  return (
    (typeof histObj.projectId === 'string' && histObj.projectId.trim().length > 0) ||
    Boolean(process.env.ZEN_PROJECT_ID?.trim())
  );
}

/**
 * Resolves the raw `history` reporter option into a normalized `HistoryConfig`
 * and the matching `enableHistory` value.
 *
 * Handles `false`/`true` shorthands, `{ mode: 'off' | 'local' | 'remote' }`
 * objects, unknown modes, and invalid values. Remote mode without a server URL
 * falls back to local history; remote mode missing an API key or explicit
 * project id records fatal errors because ingestion would fail post-run.
 *
 * @param rawHistory - Raw `history` value from the merged config (`undefined` when unset).
 * @returns Normalized history config, enableHistory value, warnings, and fatal errors.
 */
export function resolveHistoryOptions(rawHistory: unknown): HistoryResolution {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (rawHistory === undefined) {
    return { history: undefined, enableHistory: 'auto', warnings, errors };
  }

  if (rawHistory === false) {
    return { history: false, enableHistory: false, warnings, errors };
  }

  if (rawHistory === true) {
    if (!process.env.ZEN_PROJECT_ID?.trim()) {
      warnings.push(PROJECT_ID_ADVISORY);
    }
    return { history: true, enableHistory: true, warnings, errors };
  }

  if (typeof rawHistory !== 'object' || rawHistory === null || Array.isArray(rawHistory)) {
    warnings.push(
      `Invalid history configuration "${String(rawHistory)}". Falling back to default local history.`
    );
    return { history: undefined, enableHistory: true, warnings, errors };
  }

  const histObj = rawHistory as Record<string, unknown>;
  const mode = histObj.mode;

  if (mode === 'off') {
    return { history: rawHistory as HistoryConfig, enableHistory: false, warnings, errors };
  }

  if (mode === 'local' || mode === undefined) {
    if (!hasExplicitProjectId(histObj)) {
      warnings.push(PROJECT_ID_ADVISORY);
    }
    return { history: rawHistory as HistoryConfig, enableHistory: true, warnings, errors };
  }

  if (mode === 'remote') {
    const hasServerUrl =
      (typeof histObj.serverUrl === 'string' && histObj.serverUrl.trim().length > 0) ||
      Boolean(process.env.ZEN_SERVER_URL?.trim());
    if (!hasServerUrl) {
      warnings.push(
        'Invalid history configuration for remote mode (missing or empty "serverUrl" or ZEN_SERVER_URL). Falling back to local history.'
      );
      return { history: undefined, enableHistory: true, warnings, errors };
    }

    if (
      !(typeof histObj.apiKey === 'string' && histObj.apiKey.trim().length > 0) &&
      !process.env.ZEN_SERVER_API_KEY?.trim()
    ) {
      errors.push(
        'Remote history mode requires an API key: set "history.apiKey" in your config or the ZEN_SERVER_API_KEY environment variable; ingestion requests are rejected by the server without one.'
      );
    }
    if (!hasExplicitProjectId(histObj)) {
      errors.push(
        'Remote history mode requires an explicit project id: set "history.projectId" in your config or the ZEN_PROJECT_ID environment variable. Remote ingestion cannot derive a project id from the project name, so ingestion would fail once the run completes.'
      );
    }
    return { history: rawHistory as HistoryConfig, enableHistory: true, warnings, errors };
  }

  warnings.push(`Unknown history mode "${String(mode)}". Falling back to default local history.`);
  return { history: undefined, enableHistory: true, warnings, errors };
}
