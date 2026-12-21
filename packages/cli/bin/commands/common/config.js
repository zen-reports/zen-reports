import { existsSync, readFileSync, statSync } from 'fs';
import { resolve } from 'path';
import { loadZenConfig } from '../../../dist/index.js';

/**
 * Returns the path to the cached resolved Zen config file (`<historyDir>/.zen-config.json`).
 *
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name.
 * @returns {string} Absolute path to `.zen-config.json`.
 */
function cachedZenConfigPath(cwd, historyDir = 'zen-report') {
  return resolve(cwd, historyDir, '.zen-config.json');
}

/**
 * Reads the resolved Zen configuration, checking `<historyDir>/.zen-config.json` first and falling back to the project Zen config file (`zen.config.ts`/`.js`).
 *
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name.
 * @returns {object | null} Parsed Zen configuration object, or null if not found or invalid.
 */
export function readResolvedZenConfig(cwd, historyDir = 'zen-report') {
  try {
    const cachedPath = cachedZenConfigPath(cwd, historyDir);
    if (existsSync(cachedPath)) {
      return JSON.parse(readFileSync(cachedPath, 'utf-8'));
    }
    return loadZenConfig(cwd, cwd);
  } catch {
    /* ignore config parse errors */
  }
  return null;
}

/**
 * Reads partial remote history fields from `<historyDir>/.zen-config.json` or the
 * project Zen config file (`zen.config.ts`/`.js`) whenever `history.mode === 'remote'`,
 * without requiring both `serverUrl` and `apiKey` to be present simultaneously.
 *
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name.
 * @returns {object | null} Partial remote history config when `history.mode === 'remote'`, else null.
 */
function readRemoteHistoryFields(cwd, historyDir = 'zen-report') {
  const hasCachedConfig = existsSync(cachedZenConfigPath(cwd, historyDir));
  const zenConfig = readResolvedZenConfig(cwd, historyDir);
  if (zenConfig?.history?.mode !== 'remote') return null;

  let apiKey = zenConfig.history.apiKey;
  if (!apiKey && hasCachedConfig) {
    // Only fall back to project zen.config when .zen-config.json was read (it may omit apiKey);
    // when no .zen-config.json exists, readResolvedZenConfig already called loadZenConfig.
    try {
      const projectConfig = loadZenConfig(cwd, cwd);
      apiKey = projectConfig?.history?.apiKey;
    } catch {
      /* ignore config parse errors */
    }
  }
  return {
    ...zenConfig.history,
    apiKey,
  };
}

/**
 * Resolves remote history configuration from `<historyDir>/.zen-config.json` or the project Zen config file (`zen.config.ts`/`.js`).
 * The server URL falls back to `ZEN_SERVER_URL` and the API key to `ZEN_SERVER_API_KEY` when unset in config.
 *
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name.
 * @returns {object | null} Remote history config if remote mode is configured with serverUrl and apiKey, else null.
 */
export function resolveRemoteHistoryConfig(cwd, historyDir = 'zen-report') {
  const fields = readRemoteHistoryFields(cwd, historyDir);
  if (!fields) return null;
  const serverUrl = fields.serverUrl || process.env.ZEN_SERVER_URL;
  const apiKey = fields.apiKey || process.env.ZEN_SERVER_API_KEY;
  if (serverUrl && apiKey) {
    return {
      ...fields,
      serverUrl,
      apiKey,
    };
  }
  return null;
}

/**
 * Extracts the value that follows a known flag from a CLI argument list.
 *
 * @param {string[]} args - Raw CLI arguments.
 * @param {string} flag - Flag name, e.g. `--project`.
 * @returns {string | undefined} Flag value, or undefined when the flag is absent.
 */
export function getFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx < 0) return undefined;
  const val = args[idx + 1];
  if (val === undefined || val.startsWith('-')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return val;
}

/**
 * Resolves remote history credentials for remote browsing commands and reports which
 * required values could not be resolved, so callers can name the missing server URL
 * and/or API key precisely instead of a generic "config or API key missing".
 *
 * CLI flags take precedence over environment variables, which take precedence over the
 * Zen config file — mirroring the resolution order of `zr history upload`.
 *
 * @param {string[]} args - Raw CLI arguments to scan for `--server-url`, `--api-key`, and `--project-id` values.
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name used to resolve the Zen config.
 * @returns {{ serverUrl: string | undefined, apiKey: string | undefined, projectId: string | undefined, missing: string[] }} Resolved credentials plus human-readable names of any required values that are missing.
 */
export function resolveRemoteBrowseCredentials(args, cwd, historyDir = 'zen-report') {
  const configRemote = readRemoteHistoryFields(cwd, historyDir) || {};
  const serverUrl =
    getFlagValue(args, '--server-url') || process.env.ZEN_SERVER_URL || configRemote.serverUrl;
  const apiKey =
    getFlagValue(args, '--api-key') || process.env.ZEN_SERVER_API_KEY || configRemote.apiKey;
  const projectId =
    getFlagValue(args, '--project-id') || process.env.ZEN_PROJECT_ID || configRemote.projectId;
  const missing = [];
  if (!serverUrl) missing.push('server URL');
  if (!apiKey) missing.push('API key');
  return { serverUrl, apiKey, projectId, missing };
}

/**
 * Resolves remote history credentials once for remote browsing commands (`zr show --remote`,
 * `zr history runs --remote`, `zr history report --remote`, `zr history projects --remote`),
 * returning both the remote config (when complete) and the list of missing credential names.
 *
 * @param {string[]} args - Raw CLI arguments to scan for `--server-url`, `--api-key`, and `--project-id` values.
 * @param {string} cwd - Current working directory.
 * @param {string} [historyDir='zen-report'] - Output directory name used to resolve the Zen config.
 * @returns {{ remoteConfig: object | null, missing: string[] }} Resolved remote config when both serverUrl and apiKey resolve (else null) and the missing credential names.
 */
export function resolveRemoteBrowseOnce(args, cwd, historyDir = 'zen-report') {
  const { serverUrl, apiKey, projectId, missing } = resolveRemoteBrowseCredentials(
    args,
    cwd,
    historyDir
  );
  return {
    remoteConfig: missing.length === 0 ? { mode: 'remote', serverUrl, apiKey, projectId } : null,
    missing,
  };
}

/**
 * Capitalizes the first character of a string.
 *
 * @param {string} text - Text to capitalize.
 * @returns {string} Text with its first character uppercased.
 */
export function capitalizeFirst(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Builds a clause naming which remote credential values could not be resolved,
 * so `--remote` messages point at the exact value to supply instead of a generic
 * "configuration or API key is missing".
 *
 * @param {string[]} missing - Human-readable names of the missing values (e.g. `['server URL', 'API key']`).
 * @returns {string} Clause like "the remote server URL and API key are missing".
 */
export function missingCredentialsClause(missing) {
  if (missing.length === 0) return 'the remote credentials could not be resolved';
  const missingList = missing.join(' and ');
  const isMissing = missing.length === 1 ? 'is' : 'are';
  return `the remote ${missingList} ${isMissing} missing`;
}

/**
 * Pings the remote server's /health endpoint with a timeout and reports the HTTP
 * status and round-trip latency, so slow-but-working servers stay distinguishable
 * from unreachable ones. Shared by the interactive menu and `zr history health`.
 *
 * @param {string} rawServerUrl - Base URL of the remote Zen server (trailing slashes are tolerated).
 * @param {number} timeoutMs - Abort timeout in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number | null, elapsedMs: number | null, timedOut: boolean, error: string | null }>} Ping result; ok is true for 2xx/3xx responses.
 */
export async function pingRemoteHealth(rawServerUrl, timeoutMs) {
  const serverUrl = rawServerUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  try {
    const res = await fetch(`${serverUrl}/health`, { signal: controller.signal });
    const elapsedMs = Date.now() - startedAt;
    return { ok: res.ok, status: res.status, elapsedMs, timedOut: false, error: null };
  } catch (err) {
    return {
      ok: false,
      status: null,
      elapsedMs: null,
      timedOut: err?.name === 'AbortError',
      error: err?.message || String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks SQLite history database file size and outputs proactive maintenance tips if size exceeds thresholds.
 *
 * @param {string} historyDir - Output directory name.
 * @param {string} [cwd=process.cwd()] - Current working directory.
 */
export function checkDatabaseSizeWarning(historyDir, cwd = process.cwd()) {
  const dbPath = resolve(cwd, historyDir, 'history.db');
  if (!existsSync(dbPath)) return;

  try {
    const stats = statSync(dbPath);
    const sizeBytes = stats.size;
    const mb = (sizeBytes / (1024 * 1024)).toFixed(1);

    // Warning threshold: >= 250 MB
    if (sizeBytes >= 250 * 1024 * 1024) {
      console.warn(
        `\n\x1b[33m⚠️  Notice: SQLite history database (${historyDir}/history.db) has reached ${mb} MB.\x1b[0m`
      );
      console.warn(
        `\x1b[33m   Consider cleaning old runs to maintain snappy load times and recover disk space:\x1b[0m`
      );
      console.warn(`   \x1b[36m${'npx'} zr history clean --keep 50\x1b[0m\n`);
    }
  } catch {
    /* ignore stat errors */
  }
}
