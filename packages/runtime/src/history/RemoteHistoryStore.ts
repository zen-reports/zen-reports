import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'node:stream';
import { buildRunId, normalizeRunner } from '../runHistory.js';
import { getGitBranch, getGitCommit } from '../gitUtils.js';
import { getExecutionEnvironment } from '../system.js';
import {
  buildSuitesFromCases,
  DEFAULT_ATTACHMENT_UPLOAD_TIMEOUT_MS,
  DEFAULT_MAX_ATTACHMENT_SIZE_BYTES,
  DEFAULT_REMOTE_TIMEOUT_MS,
  DEFAULT_TEST_ENVIRONMENT,
  normalizeHistoryFilters,
} from '@zen-reports/zen-core';
import { aggregateAttachmentNotices } from './attachmentNotices.js';
import type { HistoryStore } from './HistoryStore.js';
import type { WriteRunHistoryOptions } from '../runHistoryWriter.js';
import type {
  Attachment,
  AttachmentNotice,
  AttachmentNoticeCategory,
  AttachmentNoticeSeverity,
  CoverageHistoryData,
  CoverageHistoryQueryOptions,
  CoverageReportPayload,
  CoverageRunFileReport,
  CoverageRunReport,
  FailedAttempt,
  HistoryAnalyticsSection,
  HistoryData,
  HistoryFilterOptions,
  HistoryQueryOptions,
  ReportData,
  RemoteHistoryConfig,
  RemoteProjectSummary,
  TestCase,
  TestStep,
} from '@zen-reports/zen-core';

interface RemoteRunDto {
  id: string;
  runName: string;
  projectId?: string;
  projectName: string;
  startedAt: string;
  endedAt: string;
  runDurationMs: number;
  runSequentialDurationMs: number | null;
  runTotal: number;
  runPassed: number;
  runFlaky?: number;
  runFailed: number;
  runSkipped: number;
  runTimedOut: number;
  runInterrupted: number;
  runWorkers: number | null;
  runProjects: number | null;
  gitBranch: string | null;
  executorName?: string | null;
  executorEmail?: string | null;
  gitCommit: string | null;
  gitCommitFull: string | null;
  runnerVersion?: string | null;
  runner?: string | null;
  osName?: string | null;
  executionEnvironment?: string | null;
  testEnvironment?: string | null;
  configWarnings?: string[] | null;
  systemNotices?: string[] | null;
  notices?: AttachmentNotice[] | null;
}

/** Local binary attachment queued for upload with test-case linkage metadata. */
interface AttachmentToUpload {
  file: string;
  title: string;
  project?: string;
  status?: string;
  name: string;
  contentType?: string;
  absPath: string;
  size: number;
}

/** Result of attempting to upload one binary attachment to remote object storage. */
type UploadAttachmentResult =
  { ok: true; s3Key: string; s3Url?: string } | { ok: false; notice: AttachmentNotice };

interface RemoteTestCaseDto {
  id: string;
  file: string;
  suite?: string | null;
  title: string;
  project?: string | null;
  status: 'passed' | 'failed' | 'skipped' | 'timedOut' | 'interrupted';
  durationMs: number;
  attempts: number;
  failedAttempts: number;
  passedOnRetry: number;
  errorMessage?: string | null;
  errorLine?: number | null;
  errorFile?: string | null;
  tags?: string[];
}

/** Attachment row as returned by the server's per-test detail endpoint. */
interface RemoteAttachmentDto {
  name: string;
  contentType?: string | null;
  s3Url?: string | null;
  bodyText?: string | null;
  sizeBytes?: number | null;
  url?: string | null;
}

/** Heavy detail blob as returned by the server's per-test detail endpoint. */
interface RemoteTestDetailDto {
  details?: {
    errorStack?: string | null;
    stepsJson?: unknown | null;
    failedAttemptsJson?: unknown | null;
    stdoutJson?: unknown | null;
    stderrJson?: unknown | null;
  } | null;
  attachments?: RemoteAttachmentDto[];
}

/**
 * Casts an unknown JSON value to a TestStep list.
 *
 * @param value - Raw JSON array from the detail endpoint.
 * @returns The parsed list, or undefined when absent or empty.
 */
const toStepList = (value: unknown): TestStep[] | undefined =>
  Array.isArray(value) && value.length > 0 ? (value as TestStep[]) : undefined;

/**
 * Casts an unknown JSON value to a string list.
 *
 * @param value - Raw JSON array from the detail endpoint.
 * @returns The parsed list, or undefined when absent or empty.
 */
const toStrList = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.length > 0 ? (value as string[]) : undefined;

/** Upper bound for a server-supplied presign `uploadTimeoutMs` hint: 1 hour (matches presign expiry and avoids Node's 32-bit `setTimeout` overflow). */
const MAX_PRESIGN_UPLOAD_TIMEOUT_HINT_MS = 3_600_000;

/** Epoch ISO string used when a legacy `/api/v1/runs` entry has an unparsable `startedAt` timestamp. */
const EPOCH_ISO = '1970-01-01T00:00:00.000Z';

/**
 * Validates that every entry in a remote `files` array matches the required `HistoryFileRow`
 * breakdown contract, failing closed against legacy compact or malformed server responses.
 *
 * @param rows - Raw `files` array from `/api/v1/history`.
 * @param url - Request URL used in error messages (redacted before inclusion).
 * @returns {void}
 */
function validateHistoryFileRows(rows: unknown[], url: string): void {
  const stringFields = ['run_id', 'started_at', 'file', 'project'] as const;
  const countFields = [
    'total',
    'passed',
    'flaky',
    'failed',
    'timed_out',
    'interrupted',
    'skipped',
  ] as const;

  for (let i = 0; i < rows.length; i++) {
    const entry = rows[i];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid history response from ${redactUrl(url)}: expected "files[${i}]" to be an object`
      );
    }
    const row = entry as Record<string, unknown>;
    for (const field of stringFields) {
      if (typeof row[field] !== 'string') {
        throw new RemoteNetworkError(
          'invalid-response',
          `Invalid history response from ${redactUrl(url)}: expected "files[${i}].${field}" to be a string`
        );
      }
    }
    if (Number.isNaN(Date.parse(row.started_at as string))) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid history response from ${redactUrl(url)}: expected "files[${i}].started_at" to be a valid timestamp`
      );
    }
    for (const field of countFields) {
      const value = row[field];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        throw new RemoteNetworkError(
          'invalid-response',
          `Invalid history response from ${redactUrl(url)}: expected "files[${i}].${field}" to be a non-negative integer`
        );
      }
    }
    const avgDuration = row.avg_duration_ms;
    if (
      avgDuration !== undefined &&
      avgDuration !== null &&
      (typeof avgDuration !== 'number' || !Number.isFinite(avgDuration) || avgDuration < 0)
    ) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid history response from ${redactUrl(url)}: expected "files[${i}].avg_duration_ms" to be a non-negative finite number or null`
      );
    }
  }
}

/**
 * Validates that every row in `flaky` matches the canonical `HistoryFlakyRow` contract.
 *
 * Fails closed with `RemoteNetworkError('invalid-response', ...)` when a remote server omits
 * `recovered_by_retry` or returns malformed field types/timestamps (for example, legacy servers
 * that emit `flaky_runs` instead of `recovered_by_retry`).
 *
 * @param rows - Raw `flaky` array from `/api/v1/history`.
 * @param url - Request URL used in error messages (redacted before inclusion).
 * @returns {void}
 */
function validateHistoryFlakyRows(rows: unknown[], url: string): void {
  const stringFields = ['suite', 'file', 'title', 'project'] as const;
  const countFields = ['failed_runs', 'passed_runs', 'recovered_by_retry', 'total_runs'] as const;
  const timestampFields = ['last_flaky_at', 'last_seen_at'] as const;

  for (let i = 0; i < rows.length; i++) {
    const entry = rows[i];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid history response from ${redactUrl(url)}: expected "flaky[${i}]" to be an object`
      );
    }
    const row = entry as Record<string, unknown>;
    for (const field of stringFields) {
      if (typeof row[field] !== 'string') {
        throw new RemoteNetworkError(
          'invalid-response',
          `Invalid history response from ${redactUrl(url)}: expected "flaky[${i}].${field}" to be a string`
        );
      }
    }
    for (const field of countFields) {
      const value = row[field];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        throw new RemoteNetworkError(
          'invalid-response',
          `Invalid history response from ${redactUrl(url)}: expected "flaky[${i}].${field}" to be a non-negative integer`
        );
      }
    }
    for (const field of timestampFields) {
      const value = row[field];
      if (
        value !== undefined &&
        value !== null &&
        (typeof value !== 'string' || Number.isNaN(Date.parse(value)))
      ) {
        throw new RemoteNetworkError(
          'invalid-response',
          `Invalid history response from ${redactUrl(url)}: expected "flaky[${i}].${field}" to be a valid timestamp string or null`
        );
      }
    }
  }
}

/**
 * Validates that a parsed `/api/v1/history` payload matches the `HistoryData` shape.
 *
 * When `sections` is provided, only requested core sections (`runs`, `flaky`, `regressions`,
 * `slowest`; with `project_trends` mapped to `runs`) are required to be arrays; omitted or
 * `null` unrequested core sections are normalized to `[]` so servers that omit unrequested keys
 * remain compatible. Any present-but-non-array section (core or optional, whether requested or
 * not) throws `RemoteNetworkError('invalid-response', ...)`. Omitted optional sections (`files`,
 * `tests`, `project_trends`) are left `undefined` so callers can detect missing server support
 * and warn instead of throwing.
 *
 * @param payload - Raw parsed JSON response body.
 * @param url - Request URL used for redacted error context.
 * @param sections - Optional subset of sections requested by the caller.
 * @returns The validated (and normalized) `HistoryData` object.
 */
function validateHistoryData(
  payload: unknown,
  url: string,
  sections?: readonly HistoryAnalyticsSection[]
): HistoryData {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new RemoteNetworkError(
      'invalid-response',
      `Invalid history response from ${redactUrl(url)}: expected a JSON object`
    );
  }
  const record = payload as Record<string, unknown>;
  const coreFields = ['runs', 'flaky', 'regressions', 'slowest'] as const;
  const requestedSet =
    sections && sections.length > 0
      ? new Set(sections.map((s) => (s === 'project_trends' ? 'runs' : s)))
      : null;

  for (const field of coreFields) {
    const isRequired = requestedSet === null || requestedSet.has(field);
    if (record[field] == null && !isRequired) {
      record[field] = [];
      continue;
    }
    if (!Array.isArray(record[field])) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid history response from ${redactUrl(url)}: expected "${field}" to be an array`
      );
    }
  }
  for (const field of ['files', 'tests', 'project_trends'] as const) {
    if (record[field] != null && !Array.isArray(record[field])) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid history response from ${redactUrl(url)}: expected "${field}" to be an array`
      );
    }
  }
  if (record.files != null) {
    validateHistoryFileRows(record.files as unknown[], url);
  }
  validateHistoryFlakyRows(record.flaky as unknown[], url);
  return record as unknown as HistoryData;
}

/**
 * Logs a warning when the remote server signals truncated history sections via `X-Zen-Truncated`.
 *
 * @param res - Fetch response from `/api/v1/history`.
 * @returns {void}
 */
function warnIfTruncated(res: Response): void {
  const truncated = res.headers?.get?.('X-Zen-Truncated');
  if (truncated) {
    console.warn(
      `[RemoteHistoryStore] Remote history response was truncated (${truncated}); newest runs were retained up to the server row cap. Narrow --window-size or add --project to see complete results.`
    );
  }
}

/**
 * Formats a byte count as a MiB value with two decimal places for human-readable warnings.
 *
 * @param bytes - Size in bytes.
 * @returns The size expressed in MiB, e.g. `"3.00"` for 3_145_728 bytes.
 */
const formatMiB = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(2);

/**
 * Formats a timeout duration in milliseconds using exact seconds when evenly divisible by 1000.
 *
 * @param ms - Timeout duration in milliseconds.
 * @returns Human-readable duration string, e.g. `"300s"` or `"1500ms"`.
 */
const formatDuration = (ms: number): string => (ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`);

/**
 * Builds a structured attachment upload notice with consistent test-case linkage metadata.
 *
 * @param runId - Unique identifier of the test run.
 * @param item - Attachment metadata including test file, title, and optional project.
 * @param category - Failure or skip category.
 * @param severity - Notice severity (`'warning'` for skips, `'error'` for failures).
 * @param reason - Human-readable description of why the attachment was skipped or failed.
 * @returns Populated `AttachmentNotice` record.
 */
function buildAttachmentNotice(
  runId: string,
  item: {
    name: string;
    file: string;
    title: string;
    project?: string;
    size?: number;
  },
  category: AttachmentNoticeCategory,
  severity: AttachmentNoticeSeverity,
  reason: string
): AttachmentNotice {
  const project = item.project || 'default';
  return {
    severity,
    category,
    reason,
    attachment: {
      name: item.name,
      ...(item.size !== undefined ? { sizeBytes: item.size } : {}),
      testFile: item.file,
      testTitle: item.title,
      ...(item.project ? { project: item.project } : {}),
      testId: `${runId}::${project}::${item.file}::${item.title}`,
    },
  };
}

/**
 * Options for constructing a `RemoteHistoryStore`. Extends the shared `RemoteHistoryConfig`
 * (including the `uploadTimeoutMs` and `maxAttachmentSizeBytes` attachment upload bounds)
 * with the local report output directory.
 */
export interface RemoteHistoryStoreOptions extends RemoteHistoryConfig {
  outputDir?: string;
}

/**
 * HTTP error returned by the remote Zen server, preserving the HTTP status code
 * (e.g. 400 or 403 for project-scope validation errors).
 */
export class RemoteHistoryError extends Error {
  readonly status: number;

  /**
   * Creates a RemoteHistoryError.
   *
   * @param status - HTTP status code returned by the server.
   * @param message - Human-readable error description.
   */
  constructor(status: number, message: string) {
    super(message);
    this.name = 'RemoteHistoryError';
    this.status = status;
  }
}

/**
 * Discriminated failure category for non-HTTP remote store errors.
 */
export type RemoteNetworkErrorKind =
  'timeout' | 'unreachable' | 'invalid-json' | 'invalid-response';

/**
 * Error thrown for non-HTTP failures when communicating with the remote Zen server
 * (request timeouts, unreachable hosts, malformed JSON responses, or invalid response shapes).
 */
export class RemoteNetworkError extends Error {
  readonly kind: RemoteNetworkErrorKind;

  /**
   * Creates a RemoteNetworkError.
   *
   * @param kind - Category of failure (`timeout`, `unreachable`, `invalid-json`, or `invalid-response`).
   * @param message - Human-readable error description.
   * @param options - Optional Error options (e.g. `{ cause }`).
   */
  constructor(kind: RemoteNetworkErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'RemoteNetworkError';
    this.kind = kind;
  }
}

/**
 * Removes embedded userinfo (`user:pass@`) from a URL string so credentials are not leaked in logs or errors.
 *
 * @param url - Raw URL string to redact.
 * @returns URL string with username and password removed, or the original string if parsing fails.
 */
function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) {
      parsed.username = '';
      parsed.password = '';
      return parsed.toString();
    }
    return url;
  } catch {
    return url;
  }
}

/**
 * Remote HTTP implementation of `HistoryStore`.
 * Targets a centralized Zen Reports ingestion service (`@zen-reports/zen-server` or remote Zen Server endpoint).
 * Streams test run metadata, lightweight test cases, and uploads binary attachments via presigned S3 URLs.
 */
export class RemoteHistoryStore implements HistoryStore {
  readonly serverUrl: string;
  readonly apiKey?: string;
  readonly projectId?: string;
  readonly runId?: string;
  readonly timeoutMs: number;
  readonly uploadTimeoutMs: number;
  readonly maxAttachmentSizeBytes: number;
  readonly outputDir: string;
  private readonly hasExplicitUploadTimeout: boolean;
  private lastSavedRunName?: string;
  private lastSaveNotices: AttachmentNotice[] = [];

  /**
   * Returns the server-assigned run name from the most recent `saveRun` call, if available.
   *
   * @returns The resolved run name, or undefined if not yet saved.
   */
  getLastSavedRunName(): string | undefined {
    return this.lastSavedRunName;
  }

  /**
   * Returns the structured attachment upload notices collected during the most recent `saveRun`
   * call (including notices collected before a failed ingestion POST, so fallback paths can
   * salvage them).
   *
   * @returns Array of structured attachment notices from the latest `saveRun` attempt.
   */
  getLastSavedAttachmentNotices(): AttachmentNotice[] {
    return [...this.lastSaveNotices];
  }

  /**
   * Creates a remote history store and resolves its bounded attachment upload settings.
   *
   * @param options - Remote history configuration. `uploadTimeoutMs` and `maxAttachmentSizeBytes`
   * must be positive finite numbers when provided, otherwise a clear error is thrown.
   * `uploadTimeoutMs` defaults to `Math.max(timeoutMs, 300000)` (or a valid server-supplied
   * presign `uploadTimeoutMs` hint capped at 1 hour and never below `timeoutMs`) and
   * `maxAttachmentSizeBytes` defaults to 200 MiB when omitted.
   */
  constructor(options: RemoteHistoryStoreOptions) {
    this.serverUrl = (options.serverUrl || process.env.ZEN_SERVER_URL || '').replace(/\/+$/, '');
    this.apiKey = options.apiKey || process.env.ZEN_SERVER_API_KEY;
    this.projectId = options.projectId || process.env.ZEN_PROJECT_ID;
    this.runId = options.runId || process.env.ZEN_REPORTER_RUN_ID || process.env.GITHUB_RUN_ID;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_REMOTE_TIMEOUT_MS;
    this.hasExplicitUploadTimeout = options.uploadTimeoutMs !== undefined;
    if (options.uploadTimeoutMs !== undefined) {
      if (!Number.isFinite(options.uploadTimeoutMs) || options.uploadTimeoutMs <= 0) {
        throw new Error(
          `[RemoteHistoryStore] Invalid uploadTimeoutMs (${options.uploadTimeoutMs}): must be a positive finite number of milliseconds.`
        );
      }
    }
    this.uploadTimeoutMs =
      options.uploadTimeoutMs ?? Math.max(this.timeoutMs, DEFAULT_ATTACHMENT_UPLOAD_TIMEOUT_MS);
    if (options.maxAttachmentSizeBytes !== undefined) {
      if (!Number.isFinite(options.maxAttachmentSizeBytes) || options.maxAttachmentSizeBytes <= 0) {
        throw new Error(
          `[RemoteHistoryStore] Invalid maxAttachmentSizeBytes (${options.maxAttachmentSizeBytes}): must be a positive finite number of bytes.`
        );
      }
    }
    this.maxAttachmentSizeBytes =
      options.maxAttachmentSizeBytes ?? DEFAULT_MAX_ATTACHMENT_SIZE_BYTES;
    this.outputDir = options.outputDir ?? 'zen-report';
  }

  /**
   * Fetches a URL with the store's configured timeout (or an explicit remaining deadline)
   * and wraps network or timeout errors in `RemoteNetworkError`.
   *
   * Preserves any caller-supplied `init.signal` via `AbortSignal.any` when present.
   *
   * @param url - Absolute URL to request.
   * @param init - Optional fetch request init options.
   * @param timeoutMs - Optional timeout override in milliseconds (defaults to `this.timeoutMs`).
   * @returns The fetch Response object.
   */
  private async fetchWithTimeout(
    url: string,
    init: RequestInit = {},
    timeoutMs: number = this.timeoutMs
  ): Promise<Response> {
    const safeUrl = redactUrl(url);
    if (timeoutMs <= 0) {
      throw new RemoteNetworkError(
        'timeout',
        `Request to ${safeUrl} timed out before starting (remaining budget ${Math.max(0, timeoutMs)}ms of ${this.timeoutMs}ms)`
      );
    }
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    const signal = init.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    try {
      return await fetch(url, { ...init, signal });
    } catch (err) {
      if (init.signal?.aborted) {
        throw err;
      }
      if (controller.signal.aborted || (err as Error)?.name === 'AbortError') {
        throw new RemoteNetworkError(
          'timeout',
          `Request to ${safeUrl} timed out after ${timeoutMs}ms`,
          { cause: err }
        );
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new RemoteNetworkError(
        'unreachable',
        `Failed to reach remote server (${safeUrl}): ${message}`,
        { cause: err }
      );
    } finally {
      clearTimeout(id);
    }
  }

  /**
   * Parses a JSON response body, throwing a `RemoteNetworkError` when the body is not valid JSON.
   *
   * @param res - Fetch Response object to parse.
   * @param url - Request URL used for error context.
   * @returns Parsed JSON body typed as `T`.
   */
  private async parseJsonResponse<T>(res: Response, url: string): Promise<T> {
    try {
      return (await res.json()) as T;
    } catch (err) {
      const safeUrl = redactUrl(url);
      const message = err instanceof Error ? err.message : String(err);
      throw new RemoteNetworkError(
        'invalid-json',
        `Invalid JSON response from ${safeUrl} (HTTP ${res.status}): ${message}`,
        { cause: err }
      );
    }
  }

  /**
   * Extracts a human-readable error message from a failed HTTP response.
   *
   * @param res - Failed fetch Response object.
   * @returns Error message text from JSON body or raw response text.
   */
  private async readErrorMessage(res: Response): Promise<string> {
    const text = await res.text().catch(() => '');
    if (!text) return res.statusText || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: string; message?: string };
      return parsed.error || parsed.message || text;
    } catch {
      return text;
    }
  }

  /**
   * Fetches a JSON resource authenticated with the store's API key, using the store's timeout
   * and degrading gracefully to `null` on failure.
   *
   * @param url - Absolute URL of the resource to fetch.
   * @param onError - Optional callback invoked with the error message when the request fails.
   * @returns Parsed JSON body, or null when the request fails or returns a non-OK status.
   */
  private async fetchJson<T>(url: string, onError?: (message: string) => void): Promise<T | null> {
    try {
      const res = await this.fetchWithTimeout(url, { headers: this.getHeaders() });
      if (!res.ok) {
        return null;
      }
      return await this.parseJsonResponse<T>(res, url);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (onError) {
        onError(message);
      } else {
        console.warn(`[RemoteHistoryStore] Failed to fetch ${redactUrl(url)}: ${message}`);
      }
      return null;
    }
  }

  /**
   * Fetches multiple JSON resources with bounded concurrency (5 at a time), preserving input order.
   * Logs at most one summary warning per batch if any requests fail.
   *
   * @param urls - List of absolute URLs to fetch.
   * @returns Parsed JSON bodies in the same order as urls (null for failed requests).
   */
  private async fetchJsonBatch<T>(urls: string[]): Promise<(T | null)[]> {
    const results: (T | null)[] = new Array(urls.length).fill(null);
    if (urls.length === 0) {
      return results;
    }
    let failureCount = 0;
    let firstError = '';
    const recordError = (message: string): void => {
      failureCount++;
      if (!firstError) {
        firstError = message;
      }
    };
    const CONCURRENCY = 5;
    for (let i = 0; i < urls.length; i += CONCURRENCY) {
      const chunk = urls.slice(i, i + CONCURRENCY);
      const chunkResults = await Promise.all(
        chunk.map((url) => this.fetchJson<T>(url, recordError))
      );
      for (let j = 0; j < chunkResults.length; j++) {
        results[i + j] = chunkResults[j];
      }
    }
    if (failureCount > 0) {
      console.warn(
        `[RemoteHistoryStore] ${failureCount}/${urls.length} detail request(s) failed (first error: ${firstError})`
      );
    }
    return results;
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  /**
   * Initializes the remote store by checking endpoint connectivity.
   *
   * Never throws: unreachable, timed-out, or non-OK health checks are logged as warnings.
   *
   * @returns Resolves when the connection check completes.
   */
  async init(): Promise<void> {
    // Ping server health or verify auth
    try {
      const res = await this.fetchWithTimeout(`${this.serverUrl}/health`);
      if (!res.ok) {
        console.warn(`[RemoteHistoryStore] Ingestion server health check returned ${res.status}`);
      }
    } catch (err) {
      console.warn(
        `[RemoteHistoryStore] Warning: Ingestion server unreachable at ${redactUrl(this.serverUrl)}:`,
        (err as Error).message
      );
    }
  }

  /**
   * Uploads a binary attachment file to remote storage using a presigned URL.
   *
   * The local file is streamed (not buffered in memory) with an explicit `Content-Length`, and
   * the presigned PUT is bounded by `this.uploadTimeoutMs`. Attachments larger than
   * `this.maxAttachmentSizeBytes` are skipped before the presign request is made.
   *
   * Failures (HTTP errors, timeouts, or malformed responses) are logged as warnings and
   * returned as a structured `AttachmentNotice`, so the rest of the run still ingests cleanly.
   *
   * @param runId - Unique identifier of the test run.
   * @param item - Attachment metadata, filesystem path, and test-case linkage.
   * @param projectId - Optional canonical project identifier for scope validation.
   * @returns Upload outcome containing either the storage key or a structured notice.
   */
  private async uploadAttachmentFile(
    runId: string,
    item: AttachmentToUpload,
    projectId?: string
  ): Promise<UploadAttachmentResult> {
    const { absPath: filePath, name } = item;
    const contentType = item.contentType || 'application/octet-stream';
    let stage: 'stat' | 'presign' | 'upload' = 'stat';
    let sizeBytes: number | undefined = item.size;
    try {
      // 1. Stat the file before contacting the server: enforce the configured size limit
      // so oversized attachments are skipped without spending a presign request.
      const stat = fs.statSync(filePath);
      sizeBytes = stat.size;
      if (stat.size > this.maxAttachmentSizeBytes) {
        const reason = `${formatMiB(stat.size)} MiB exceeds the ${formatMiB(this.maxAttachmentSizeBytes)} MiB maxAttachmentSizeBytes limit`;
        console.warn(`[RemoteHistoryStore] Skipping attachment "${name}" (${reason})`);
        return {
          ok: false,
          notice: buildAttachmentNotice(
            runId,
            { ...item, size: stat.size },
            'size-limit',
            'warning',
            reason
          ),
        };
      }

      // 2. Request presigned upload URL from server
      stage = 'presign';
      const presignUrl = `${this.serverUrl}/api/v1/runs/${encodeURIComponent(runId)}/attachments/presign`;
      const presignRes = await this.fetchWithTimeout(presignUrl, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({
          fileName: name,
          contentType,
          ...(projectId ? { projectId } : {}),
        }),
      });

      if (!presignRes.ok) {
        const rawDetail = await this.readErrorMessage(presignRes);
        const collapsed = rawDetail.replace(/\s+/g, ' ').trim();
        const detail = collapsed.length > 200 ? `${collapsed.slice(0, 197)}...` : collapsed;
        const reason = detail
          ? `presign rejected with HTTP ${presignRes.status}: ${detail}`
          : `presign rejected with HTTP ${presignRes.status}`;
        console.warn(
          `[RemoteHistoryStore] Attachment presign rejected (${presignRes.status}): ${detail}`
        );
        return {
          ok: false,
          notice: buildAttachmentNotice(
            runId,
            { ...item, size: sizeBytes },
            'presign-rejected',
            'error',
            reason
          ),
        };
      }

      const {
        uploadUrl,
        s3Key,
        storageKey,
        headers,
        uploadTimeoutMs: presignUploadTimeoutMs,
      } = await this.parseJsonResponse<{
        uploadUrl: string;
        s3Key?: string;
        storageKey?: string;
        headers?: Record<string, string>;
        uploadTimeoutMs?: number;
      }>(presignRes, presignUrl);
      const key = storageKey || s3Key;
      if (!uploadUrl || !key) {
        const reason = 'presign response missing uploadUrl or storage key';
        console.warn(`[RemoteHistoryStore] Attachment "${name}" failed: ${reason}`);
        return {
          ok: false,
          notice: buildAttachmentNotice(
            runId,
            { ...item, size: sizeBytes },
            'presign-malformed',
            'error',
            reason
          ),
        };
      }

      // 3. Stream the local file to the presigned URL with a bounded upload timeout.
      // Node's fetch requires `duplex: 'half'` for streaming request bodies; the RequestInit
      // typings do not model this, so the init object is cast.
      stage = 'upload';
      const effectiveUploadTimeoutMs =
        !this.hasExplicitUploadTimeout &&
        typeof presignUploadTimeoutMs === 'number' &&
        Number.isFinite(presignUploadTimeoutMs) &&
        presignUploadTimeoutMs > 0
          ? Math.max(
              this.timeoutMs,
              Math.min(presignUploadTimeoutMs, MAX_PRESIGN_UPLOAD_TIMEOUT_HINT_MS)
            )
          : this.uploadTimeoutMs;
      const readStream = fs.createReadStream(filePath);
      try {
        const uploadRes = await this.fetchWithTimeout(
          uploadUrl,
          {
            method: 'PUT',
            headers: {
              'Content-Type': contentType,
              ...(headers || {}),
              'Content-Length': String(stat.size),
            },
            body: Readable.toWeb(readStream),
            duplex: 'half',
          } as RequestInit,
          effectiveUploadTimeoutMs
        );

        if (!uploadRes.ok) {
          const reason = `upload returned HTTP ${uploadRes.status}`;
          console.warn(
            `[RemoteHistoryStore] Attachment upload "${name}" failed with HTTP ${uploadRes.status}`
          );
          return {
            ok: false,
            notice: buildAttachmentNotice(
              runId,
              { ...item, size: sizeBytes },
              'upload-failed',
              'error',
              reason
            ),
          };
        }

        return { ok: true, s3Key: key };
      } finally {
        // Release the file descriptor even when the upload fails or times out.
        readStream.destroy();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (stage === 'stat' && (err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        const reason = 'file not found on disk';
        console.warn(`[RemoteHistoryStore] Skipping attachment "${name}": ${reason}`);
        return {
          ok: false,
          notice: buildAttachmentNotice(
            runId,
            { ...item, size: undefined },
            'missing-file',
            'warning',
            reason
          ),
        };
      }
      if (stage === 'presign' && err instanceof RemoteNetworkError && err.kind === 'invalid-json') {
        const reason = `malformed presign JSON response: ${message}`;
        console.warn(`[RemoteHistoryStore] Attachment "${name}" failed: ${reason}`);
        return {
          ok: false,
          notice: buildAttachmentNotice(
            runId,
            { ...item, size: sizeBytes },
            'presign-malformed',
            'error',
            reason
          ),
        };
      }
      if (stage === 'upload' && err instanceof RemoteNetworkError && err.kind === 'timeout') {
        const reason = `upload timed out after ${formatDuration(this.uploadTimeoutMs)}`;
        console.warn(`[RemoteHistoryStore] Attachment upload "${name}" failed: ${message}`);
        return {
          ok: false,
          notice: buildAttachmentNotice(
            runId,
            { ...item, size: sizeBytes },
            'upload-timeout',
            'error',
            reason
          ),
        };
      }
      console.warn(`[RemoteHistoryStore] Attachment upload "${name}" failed: ${message}`);
      return {
        ok: false,
        notice: buildAttachmentNotice(
          runId,
          { ...item, size: sizeBytes },
          'network-error',
          'error',
          message
        ),
      };
    }
  }

  /**
   * Persists a completed test run, uploads binary attachments, and streams metadata to the server.
   *
   * Uses a minimum 30s timeout for the ingestion POST (`Math.max(this.timeoutMs, 30000)`) so
   * large payloads have extra headroom while remaining bounded.
   *
   * @param options - Execution options containing summary metrics, test cases, and attachments.
   * @returns The unique run ID assigned to this execution.
   */
  async saveRun(options: WriteRunHistoryOptions): Promise<string> {
    this.lastSavedRunName = undefined;
    this.lastSaveNotices = [];

    if (!this.projectId) {
      throw new RemoteHistoryError(
        400,
        'Remote history ingestion requires an explicit projectId (configure history.projectId or set ZEN_PROJECT_ID).'
      );
    }

    const runId = buildRunId(options.startTime, options.testRunName, options.shard, this.runId);
    const gitBranch = getGitBranch();
    const gitCommitInfo = getGitCommit();

    // Collect attachments to upload
    const uploadedAttachments: Array<{
      file: string;
      title: string;
      project?: string;
      status?: string;
      name: string;
      contentType?: string;
      s3Key: string;
      bodyText?: string;
      sizeBytes?: number;
    }> = [];

    const cwd = process.cwd();
    const outputDir = path.resolve(cwd, options.outputDir || this.outputDir);

    const pendingUploads: AttachmentToUpload[] = [];

    for (const tc of options.testCases) {
      for (const att of tc.attachments || []) {
        if (att.body) {
          // Inline text attachment
          uploadedAttachments.push({
            file: tc.fileName,
            title: tc.title,
            project: tc.project,
            status: tc.status,
            name: att.name,
            contentType: att.contentType,
            s3Key: '',
            bodyText: att.body,
          });
        } else if (att.path) {
          // Binary attachment file on disk
          const absPath = path.isAbsolute(att.path) ? att.path : path.resolve(outputDir, att.path);
          try {
            const stats = fs.statSync(absPath);
            pendingUploads.push({
              file: tc.fileName,
              title: tc.title,
              project: tc.project,
              status: tc.status,
              name: att.name,
              contentType: att.contentType,
              absPath,
              size: stats.size,
            });
          } catch (err) {
            if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
              const reason = 'file not found on disk';
              console.warn(`[RemoteHistoryStore] Skipping attachment "${att.name}": ${reason}`);
              this.lastSaveNotices.push(
                buildAttachmentNotice(
                  runId,
                  {
                    name: att.name,
                    file: tc.fileName,
                    title: tc.title,
                    project: tc.project,
                  },
                  'missing-file',
                  'warning',
                  reason
                )
              );
            } else {
              throw err;
            }
          }
        }
      }
    }

    const resolvedProjectId = this.projectId;
    const resolvedProjectName = options.projectName || this.projectId;

    // Upload with bounded concurrency (up to 5 concurrent uploads)
    const CONCURRENCY = 5;
    for (let i = 0; i < pendingUploads.length; i += CONCURRENCY) {
      const chunk = pendingUploads.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        chunk.map(async (item) => {
          const uploadResult = await this.uploadAttachmentFile(runId, item, resolvedProjectId);
          if (uploadResult.ok) {
            return {
              kind: 'uploaded' as const,
              attachment: {
                file: item.file,
                title: item.title,
                project: item.project,
                status: item.status,
                name: item.name,
                contentType: item.contentType,
                s3Key: uploadResult.s3Key,
                sizeBytes: item.size,
              },
            };
          }
          return { kind: 'notice' as const, notice: uploadResult.notice };
        })
      );
      for (const res of results) {
        if (res.kind === 'uploaded') {
          uploadedAttachments.push(res.attachment);
        } else {
          this.lastSaveNotices.push(res.notice);
        }
      }
    }

    // Prepare ingestion payload
    const payload = {
      runId,
      runName: options.testRunName,
      rawTestRunName: options.rawTestRunName ?? null,
      executorName: options.executorName ?? null,
      executorEmail: options.executorEmail ?? null,
      projectId: resolvedProjectId,
      projectName: resolvedProjectName,
      startedAt: options.startTime,
      endedAt: options.endedAt,
      runDurationMs: options.summary.duration,
      runSequentialDurationMs: options.summary.totalSequentialDuration ?? null,
      runTotal: options.summary.total,
      runPassed: options.summary.passed,
      runFlaky: options.summary.flaky ?? 0,
      runFailed: options.summary.failed,
      runSkipped: options.summary.skipped,
      runTimedOut: options.summary.timedOut ?? 0,
      runInterrupted: options.summary.interrupted ?? 0,
      runWorkers: options.summary.workers,
      runProjects: options.summary.numberOfProjects,
      stepAssertions: options.stepCategories?.assertions ?? 0,
      stepActions: options.stepCategories?.actions ?? 0,
      stepNetwork: options.stepCategories?.network ?? 0,
      stepHooks: options.stepCategories?.hooks ?? 0,
      stepWaits: options.stepCategories?.waits ?? 0,
      stepOthers: options.stepCategories?.others ?? 0,
      gitBranch: gitBranch || null,
      gitCommit: gitCommitInfo?.short || null,
      gitCommitFull: gitCommitInfo?.full || null,
      runnerVersion: options.summary.playwrightVersion ?? options.summary.vitestVersion ?? null,
      runner: options.runner ?? null,
      osName: options.summary.osName ?? null,
      executionEnvironment: options.executionEnvironment ?? getExecutionEnvironment(),
      testEnvironment:
        options.testEnvironment ?? process.env.ZEN_REPORT_ENV?.trim() ?? DEFAULT_TEST_ENVIRONMENT,
      testCases: options.testCases.map((tc: TestCase) => {
        const suite = (tc.describePath?.length ? tc.describePath.join(' > ') : tc.parent) || '';
        const attempts = tc.attempts ?? 1;
        const failedAttempts = tc.failedAttempts?.length ?? 0;
        const passedOnRetry = attempts > 1 && tc.status === 'passed' ? 1 : 0;
        const errorMessage = tc.errors?.[0]?.message ?? null;
        const errorStack = tc.errors?.[0]?.stack ?? null;
        const errorFile = tc.errors?.[0]?.location?.file ?? null;
        const errorLine = tc.errors?.[0]?.location?.line ?? null;

        return {
          id: `${runId}::${tc.project || 'default'}::${tc.fileName}::${tc.title}`,
          file: tc.fileName,
          suite: suite || null,
          title: tc.title,
          project: tc.project || null,
          status: tc.status,
          durationMs: Math.round(tc.duration),
          attempts,
          failedAttempts,
          passedOnRetry,
          errorMessage,
          errorStack,
          errorLine,
          errorFile,
          tags: tc.tags || [],
          stepsJson: tc.steps || [],
          failedAttemptsJson:
            tc.failedAttempts && tc.failedAttempts.length > 0 ? tc.failedAttempts : null,
          stdoutJson: tc.stdout || [],
          stderrJson: tc.stderr || [],
        };
      }),
      attachments: uploadedAttachments,
      notices: this.lastSaveNotices,
      configWarnings: options.configWarnings ?? [],
      systemNotices: options.systemNotices ?? [],
    };

    const ingestTimeoutMs = Math.max(this.timeoutMs, 30000);
    const res = await this.fetchWithTimeout(
      `${this.serverUrl}/api/v1/runs`,
      {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      },
      ingestTimeoutMs
    );

    if (!res.ok) {
      const detail = await this.readErrorMessage(res);
      if (res.status === 400 || res.status === 403) {
        throw new RemoteHistoryError(
          res.status,
          `Remote ingestion rejected (${res.status}) for projectId "${resolvedProjectId}": ${detail}`
        );
      }
      throw new RemoteHistoryError(
        res.status,
        `Remote ingestion failed with status ${res.status}: ${detail}`
      );
    }

    const resData = (await res.json().catch(() => null)) as { runName?: string } | null;
    if (resData?.runName) {
      this.lastSavedRunName = resData.runName;
    }

    return runId;
  }

  /**
   * Lists projects that have uploaded runs for the tenant (or the bound project for scoped keys).
   *
   * Throws `RemoteHistoryError` on HTTP failures or `RemoteNetworkError` on timeout,
   * unreachable, invalid-JSON, or invalid-response failures.
   *
   * @returns Array of project summaries ordered by lastRunAt DESC.
   */
  async getProjects(): Promise<RemoteProjectSummary[]> {
    const projectsUrl = `${this.serverUrl}/api/v1/projects`;
    const res = await this.fetchWithTimeout(projectsUrl, {
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      const detail = await this.readErrorMessage(res);
      throw new RemoteHistoryError(
        res.status,
        `Failed to list projects from remote server (${res.status}): ${detail}`
      );
    }
    const json = await this.parseJsonResponse<{ data?: unknown }>(res, projectsUrl);
    if (json?.data != null && !Array.isArray(json.data)) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid projects response from ${redactUrl(projectsUrl)}: expected "data" to be an array`
      );
    }
    return (json?.data ?? []) as RemoteProjectSummary[];
  }

  /**
   * Builds query parameters for `/api/v1/history` or `/api/v1/runs` requests, applying the store's
   * configured `projectId` as a fallback when the caller does not specify one.
   *
   * @param windowSize - Maximum number of runs to request.
   * @param filters - Normalized history filter options.
   * @param limitParamName - Query parameter name for the run limit (`windowSize` or `limit`).
   * @param sections - Optional subset of analytics sections to request on `/api/v1/history`.
   * @returns Populated `URLSearchParams` instance.
   */
  private buildHistoryQueryParams(
    windowSize: number,
    filters: HistoryFilterOptions,
    limitParamName: 'windowSize' | 'limit' = 'windowSize',
    sections?: readonly HistoryAnalyticsSection[]
  ): URLSearchParams {
    const effectiveProjectId = filters.projectId ?? this.projectId;
    const params = new URLSearchParams({ [limitParamName]: String(windowSize) });
    if (effectiveProjectId) {
      params.set('projectId', effectiveProjectId);
    }
    if (filters.executionEnvironment) {
      params.set('executionEnvironment', filters.executionEnvironment);
    }
    if (filters.testEnvironment) {
      params.set('testEnvironment', filters.testEnvironment);
    }
    if (limitParamName === 'windowSize' && sections && sections.length > 0) {
      // Remote servers do not expose a standalone `project_trends` section; per-run
      // `project_durations` are returned inside `runs`, so map `project_trends` -> `runs`.
      const mapped = new Set(sections.map((s) => (s === 'project_trends' ? 'runs' : s)));
      params.set('sections', Array.from(mapped).join(','));
    }
    return params;
  }

  /**
   * Fetches aggregated history analytics from the remote server's `/api/v1/history`
   * endpoint — runs plus the flaky/regression/slowest/files/tests sections.
   *
   * Unlike `getHistoryData`, this method does not fall back to `/api/v1/runs` when the
   * server lacks `/api/v1/history`; it returns `null` so callers can degrade gracefully
   * (e.g. warn and query local history instead).
   *
   * Falls back to this store's configured `projectId` (from options or `ZEN_PROJECT_ID`) when
   * `projectIdOrFilters` omits `projectId`.
   *
   * @param windowSize - Maximum number of runs to aggregate (default: 50).
   * @param projectIdOrFilters - Optional project ID string or filter options; projectId defaults to the store's configured projectId.
   * @param sections - Optional subset of analytics sections to request via `?sections=`.
   * @returns The aggregated history payload, or `null` when the server does not expose `/api/v1/history`.
   */
  async getHistoryAnalytics(
    windowSize = 50,
    projectIdOrFilters?: string | HistoryFilterOptions,
    sections?: readonly HistoryAnalyticsSection[]
  ): Promise<HistoryData | null> {
    const filters = normalizeHistoryFilters(projectIdOrFilters);
    const params = this.buildHistoryQueryParams(windowSize, filters, 'windowSize', sections);

    const historyUrl = `${this.serverUrl}/api/v1/history?${params.toString()}`;
    const res = await this.fetchWithTimeout(historyUrl, {
      headers: this.getHeaders(),
    });
    if (res.ok) {
      warnIfTruncated(res);
      const payload = await this.parseJsonResponse<unknown>(res, historyUrl);
      return validateHistoryData(payload, historyUrl, sections);
    }
    if (res.status === 400 || res.status === 403) {
      const detail = await this.readErrorMessage(res);
      throw new RemoteHistoryError(
        res.status,
        `Project scope error querying history analytics (${res.status}): ${detail}`
      );
    }
    // Older servers do not expose /api/v1/history — signal the caller to degrade.
    return null;
  }

  /**
   * Retrieves aggregated historical runs from the remote server, optionally scoped to a project
   * and/or execution/test environment.
   *
   * Falls back to this store's configured `projectId` (from options or `ZEN_PROJECT_ID`) when
   * `options.filters` omits `projectId`.
   *
   * Shares a single `timeoutMs` deadline across the primary `/api/v1/history` request and the
   * legacy `/api/v1/runs` fallback. A timeout or network error on `/api/v1/history` aborts
   * immediately without attempting the fallback.
   *
   * Optional `limits` is ignored here; optional `sections` is forwarded via `?sections=` (older
   * servers ignore unknown query parameters and return the full payload). When the legacy
   * `/api/v1/runs` fallback triggers (non-OK `/api/v1/history` response other than 400/403),
   * `options.sections` is ignored and a runs-only payload is returned with all other sections
   * set to `[]`.
   *
   * @param options - Query options (`windowSize` default `50`, `filters`, and optional `sections`; ignores `limits`).
   * @returns Historical run dataset.
   */
  async getHistoryData(options: HistoryQueryOptions = {}): Promise<HistoryData> {
    const windowSize = options.windowSize ?? 50;
    const filters = options.filters ?? {};
    const historyParams = this.buildHistoryQueryParams(
      windowSize,
      filters,
      'windowSize',
      options.sections
    );
    const deadline = Date.now() + this.timeoutMs;

    const historyUrl = `${this.serverUrl}/api/v1/history?${historyParams.toString()}`;
    const res = await this.fetchWithTimeout(
      historyUrl,
      { headers: this.getHeaders() },
      deadline - Date.now()
    );

    if (res.ok) {
      warnIfTruncated(res);
      const payload = await this.parseJsonResponse<unknown>(res, historyUrl);
      return validateHistoryData(payload, historyUrl, options.sections);
    }

    if (res.status === 400 || res.status === 403) {
      const detail = await this.readErrorMessage(res);
      const requestedProjectId = filters.projectId ?? this.projectId;
      const projectSuffix = requestedProjectId ? ` "${requestedProjectId}"` : '';
      throw new RemoteHistoryError(
        res.status,
        `Project scope error querying history: ${res.status} - ${detail}${projectSuffix}`
      );
    }

    // Fallback for older servers without /api/v1/history
    const runsParams = this.buildHistoryQueryParams(windowSize, filters, 'limit');
    const runsUrl = `${this.serverUrl}/api/v1/runs?${runsParams.toString()}`;
    const runsRes = await this.fetchWithTimeout(
      runsUrl,
      { headers: this.getHeaders() },
      deadline - Date.now()
    );

    if (!runsRes.ok) {
      const detail = await this.readErrorMessage(runsRes);
      if (runsRes.status === 400 || runsRes.status === 403) {
        const requestedProjectId = filters.projectId ?? this.projectId;
        const projectSuffix = requestedProjectId ? ` "${requestedProjectId}"` : '';
        throw new RemoteHistoryError(
          runsRes.status,
          `Project scope error querying runs: ${runsRes.status} - ${detail}${projectSuffix}`
        );
      }
      throw new RemoteHistoryError(
        runsRes.status,
        `Failed to query history from remote server (${runsRes.status}): ${detail}`
      );
    }

    const runsPayload = await this.parseJsonResponse<{ data?: unknown }>(runsRes, runsUrl);
    if (runsPayload?.data != null && !Array.isArray(runsPayload.data)) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid runs response from ${redactUrl(runsUrl)}: expected "data" to be an array`
      );
    }
    const runsData = (runsPayload?.data ?? []) as RemoteRunDto[];

    const sortedRunsData = runsData
      .map((r) => {
        const parsedTs = new Date(r.startedAt).getTime();
        const isValid = Number.isFinite(parsedTs);
        return {
          r,
          ts: isValid ? parsedTs : 0,
          startedAt: isValid ? r.startedAt : EPOCH_ISO,
        };
      })
      .sort((a, b) => a.ts - b.ts);

    return {
      generated_at: new Date().toISOString(),
      runs: sortedRunsData.map(({ r, startedAt }) => ({
        run_id: r.id,
        run_name: r.runName,
        started_at: startedAt,
        run_duration_ms: r.runDurationMs,
        run_sequential_duration_ms: r.runSequentialDurationMs ?? undefined,
        run_workers: r.runWorkers ?? undefined,
        run_total: r.runTotal,
        run_passed: r.runPassed,
        run_flaky: r.runFlaky ?? 0,
        run_failed: r.runFailed,
        run_skipped: r.runSkipped,
        run_timed_out: r.runTimedOut,
        run_interrupted: r.runInterrupted,
        pass_rate:
          r.runTotal > 0
            ? Math.min(100, Math.round(((r.runPassed + (r.runFlaky ?? 0)) / r.runTotal) * 100))
            : null,
        git_branch: r.gitBranch ?? undefined,
        executor_name: r.executorName ?? undefined,
        executor_email: r.executorEmail ?? undefined,
        git_commit: r.gitCommit ?? undefined,
        git_commit_full: r.gitCommitFull ?? undefined,
        runner_version: r.runnerVersion ?? undefined,
        runner: r.runner ?? undefined,
        os_name: r.osName ?? undefined,
        execution_environment: r.executionEnvironment ?? undefined,
        test_environment: r.testEnvironment ?? undefined,
      })),
      flaky: [],
      regressions: [],
      slowest: [],
      files: [],
      tests: [],
    };
  }

  /**
   * Reconstructs report data for a specific remote test run, including per-test
   * steps, console output, retry details, and attachments.
   *
   * Throws `RemoteHistoryError` on 400/403 project-scope rejections or `RemoteNetworkError`
   * on transport/parse failures. Per-test detail fetch failures degrade gracefully (missing
   * details plus one batch warning) instead of throwing.
   *
   * @param runId - Unique identifier of the test run.
   * @returns ReportData structure for UI hydration, or null if run is not found.
   */
  async getRunReport(runId: string): Promise<ReportData | null> {
    const runUrl = `${this.serverUrl}/api/v1/runs/${encodeURIComponent(runId)}`;
    const res = await this.fetchWithTimeout(runUrl, {
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      if (res.status === 400 || res.status === 403) {
        const detail = await this.readErrorMessage(res);
        throw new RemoteHistoryError(
          res.status,
          `Project scope error fetching run "${runId}" (${res.status}): ${detail}`
        );
      }
      return null;
    }

    const json = await this.parseJsonResponse<{
      run?: RemoteRunDto;
      testCases?: RemoteTestCaseDto[];
    }>(res, runUrl);
    if (!json?.run) {
      return null;
    }

    const run = json.run;
    const rawCases = json.testCases || [];

    // Lazy-load per-test details (steps, logs, retries, attachments) with bounded concurrency
    const detailUrls = rawCases.map(
      (tc) =>
        `${this.serverUrl}/api/v1/runs/${encodeURIComponent(runId)}/tests/${encodeURIComponent(
          tc.id
        )}`
    );
    const details = await this.fetchJsonBatch<RemoteTestDetailDto>(detailUrls);

    const testCases: TestCase[] = rawCases.map((tc, i) => {
      const blob = details[i]?.details;
      const steps = toStepList(blob?.stepsJson);
      const rawFailedAttempts = blob?.failedAttemptsJson;
      const failedAttempts =
        Array.isArray(rawFailedAttempts) && rawFailedAttempts.length > 0
          ? (rawFailedAttempts as FailedAttempt[])
          : undefined;
      const stdout = toStrList(blob?.stdoutJson);
      const stderr = toStrList(blob?.stderrJson);

      const attachments: Attachment[] | undefined = details[i]?.attachments?.length
        ? details[i]!.attachments.map((a) => ({
            name: a.name,
            contentType: a.contentType || 'application/octet-stream',
            path: a.url || a.s3Url || null,
            body: a.bodyText ?? null,
          }))
        : undefined;

      return {
        title: tc.title,
        parent: tc.suite || '',
        project: tc.project || '',
        fileName: tc.file,
        status: tc.status,
        duration: tc.durationMs,
        steps,
        errors: tc.errorMessage
          ? [
              {
                name: 'Error',
                message: tc.errorMessage,
                stack: blob?.errorStack || '',
                location: tc.errorLine
                  ? { file: tc.errorFile || '', line: tc.errorLine, column: 0 }
                  : null,
                snippet: '',
                cause: null,
              },
            ]
          : undefined,
        stdout,
        stderr,
        annotations: [],
        attachments,
        tags: tc.tags || [],
        describePath: tc.suite ? tc.suite.split(' > ') : [],
        attempts: tc.attempts,
        failedAttempts,
      };
    });

    const runnerVersion = run.runnerVersion ?? undefined;
    const summary = {
      total: run.runTotal,
      passed: run.runPassed,
      flaky: run.runFlaky ?? 0,
      failed: run.runFailed,
      skipped: run.runSkipped,
      timedOut: run.runTimedOut,
      interrupted: run.runInterrupted,
      duration: run.runDurationMs,
      totalSequentialDuration: run.runSequentialDurationMs || 0,
      startTime: run.startedAt,
      endTime: run.endedAt,
      workers: run.runWorkers || 1,
      numberOfProjects: run.runProjects || 1,
      gitBranch: run.gitBranch || undefined,
      gitCommit: run.gitCommit || undefined,
      gitCommitFull: run.gitCommitFull || undefined,
      playwrightVersion: run.runner === 'vitest' ? undefined : runnerVersion,
      vitestVersion: run.runner === 'vitest' ? runnerVersion : undefined,
      osName: run.osName ?? undefined,
      executionEnvironment: run.executionEnvironment || undefined,
      testEnvironment: run.testEnvironment || undefined,
    };
    const runner = normalizeRunner(run.runner, summary);
    const attachmentNotices =
      Array.isArray(run.notices) && run.notices.length > 0 ? run.notices : undefined;
    const configWarnings =
      Array.isArray(run.configWarnings) && run.configWarnings.length > 0
        ? run.configWarnings
        : undefined;
    const derivedSystemNotices = [
      ...(Array.isArray(run.systemNotices) ? run.systemNotices : []),
      ...(attachmentNotices ? aggregateAttachmentNotices(attachmentNotices) : []),
    ];
    return {
      testRun: {
        projectName: run.projectName,
        testRunName: run.runName,
        executorName: run.executorName ?? undefined,
        executorEmail: run.executorEmail ?? undefined,
        runner,
        summary,
        suites: buildSuitesFromCases(testCases),
        theme: 'Bamboo',
        configWarnings,
        systemNotices: derivedSystemNotices.length > 0 ? derivedSystemNotices : undefined,
        attachmentNotices,
      },
    };
  }

  /**
   * Uploads or idempotently replaces coverage data for a persisted run via
   * `POST /api/v1/runs/:runId/coverage`.
   *
   * Throws `RemoteHistoryError` on HTTP error responses (`400`/`401`/`403`/`404`/`409`)
   * or `RemoteNetworkError` on timeout/network/JSON failures.
   *
   * @param runId - Remote run identifier.
   * @param coverage - Canonical coverage report payload.
   * @returns Resolves once the server acknowledges coverage ingestion.
   */
  async saveCoverage(runId: string, coverage: CoverageReportPayload): Promise<void> {
    const url = `${this.serverUrl}/api/v1/runs/${encodeURIComponent(runId)}/coverage`;
    const ingestTimeoutMs = Math.max(this.timeoutMs, 30000);
    const res = await this.fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(coverage),
      },
      ingestTimeoutMs
    );

    if (!res.ok) {
      const detail = await this.readErrorMessage(res);
      throw new RemoteHistoryError(
        res.status,
        `Failed to save coverage for run "${runId}" (${res.status}): ${detail}`
      );
    }

    await this.parseJsonResponse<unknown>(res, url);
  }

  /**
   * Fetches run coverage summary and file metrics via `GET /api/v1/runs/:runId/coverage`.
   *
   * Returns `null` on `404`; throws `RemoteHistoryError` on other HTTP errors (e.g. `403`
   * project scope mismatch) and `RemoteNetworkError` on transport or malformed responses.
   *
   * @param runId - Remote run identifier.
   * @param options - Optional flags (`includeLines` defaults to `false`).
   * @returns `CoverageRunReport` or `null` when not found.
   */
  async getRunCoverage(
    runId: string,
    options: { includeLines?: boolean } = {}
  ): Promise<CoverageRunReport | null> {
    const includeLines = options.includeLines ?? false;
    const url = `${this.serverUrl}/api/v1/runs/${encodeURIComponent(runId)}/coverage?includeLines=${includeLines}`;
    const res = await this.fetchWithTimeout(url, {
      headers: this.getHeaders(),
    });

    if (res.status === 404) {
      return null;
    }

    if (!res.ok) {
      const detail = await this.readErrorMessage(res);
      throw new RemoteHistoryError(
        res.status,
        `Failed to fetch coverage for run "${runId}" (${res.status}): ${detail}`
      );
    }

    const payload = await this.parseJsonResponse<unknown>(res, url);
    const obj = payload as Record<string, unknown> | null;
    if (
      typeof obj !== 'object' ||
      obj === null ||
      Array.isArray(obj) ||
      typeof obj.runId !== 'string' ||
      typeof obj.summary !== 'object' ||
      obj.summary === null ||
      Array.isArray(obj.summary) ||
      !Array.isArray(obj.files)
    ) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid coverage response from ${redactUrl(url)}: expected runId, summary, and files array`
      );
    }

    return payload as CoverageRunReport;
  }

  /**
   * Fetches per-file coverage metrics and line hits via `GET /api/v1/runs/:runId/coverage/file`.
   *
   * Returns `null` on `404`; throws `RemoteHistoryError` on other HTTP errors and
   * `RemoteNetworkError` on transport or malformed responses.
   *
   * @param runId - Remote run identifier.
   * @param filePath - POSIX relative file path within the run's coverage report.
   * @returns `CoverageRunFileReport` or `null` when missing.
   */
  async getRunCoverageFile(runId: string, filePath: string): Promise<CoverageRunFileReport | null> {
    if (!filePath || !filePath.trim()) {
      throw new Error('filePath is required for getRunCoverageFile');
    }
    const url = `${this.serverUrl}/api/v1/runs/${encodeURIComponent(runId)}/coverage/file?path=${encodeURIComponent(filePath)}`;
    const res = await this.fetchWithTimeout(url, {
      headers: this.getHeaders(),
    });

    if (res.status === 404) {
      return null;
    }

    if (!res.ok) {
      const detail = await this.readErrorMessage(res);
      throw new RemoteHistoryError(
        res.status,
        `Failed to fetch coverage file "${filePath}" for run "${runId}" (${res.status}): ${detail}`
      );
    }

    const payload = await this.parseJsonResponse<unknown>(res, url);
    const obj = payload as Record<string, unknown> | null;
    if (
      typeof obj !== 'object' ||
      obj === null ||
      Array.isArray(obj) ||
      typeof obj.runId !== 'string' ||
      typeof obj.filePath !== 'string' ||
      typeof obj.summary !== 'object' ||
      obj.summary === null ||
      Array.isArray(obj.summary) ||
      typeof obj.lineHits !== 'object' ||
      obj.lineHits === null ||
      Array.isArray(obj.lineHits)
    ) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid coverage file response from ${redactUrl(url)}: expected runId, filePath, summary, and lineHits`
      );
    }

    return payload as CoverageRunFileReport;
  }

  /**
   * Queries historical per-run coverage summaries via `GET /api/v1/history/coverage`.
   *
   * Gracefully returns `{ runs: [] }` when an older remote server responds with `404`.
   * Falls back to `this.projectId` when `options.filters` omits `projectId`.
   *
   * @param options - Query options (`windowSize` 1..200 default 50, plus project/env/gitBranch filters).
   * @returns Historical coverage trend points ordered oldest-first.
   */
  async getCoverageHistory(
    options: CoverageHistoryQueryOptions = {}
  ): Promise<CoverageHistoryData> {
    const windowSize = Math.min(200, Math.max(1, Math.trunc(options.windowSize ?? 50)));
    const filters = options.filters ?? {};
    const params = new URLSearchParams({ windowSize: String(windowSize) });
    const effectiveProjectId = filters.projectId ?? this.projectId;
    if (effectiveProjectId) {
      params.set('projectId', effectiveProjectId);
    }
    if (filters.executionEnvironment) {
      params.set('executionEnvironment', filters.executionEnvironment);
    }
    if (filters.testEnvironment) {
      params.set('testEnvironment', filters.testEnvironment);
    }
    if (filters.gitBranch) {
      params.set('gitBranch', filters.gitBranch);
    }

    const url = `${this.serverUrl}/api/v1/history/coverage?${params.toString()}`;
    const res = await this.fetchWithTimeout(url, {
      headers: this.getHeaders(),
    });

    if (res.status === 404) {
      return { runs: [] };
    }

    if (!res.ok) {
      const detail = await this.readErrorMessage(res);
      throw new RemoteHistoryError(
        res.status,
        `Failed to query coverage history (${res.status}): ${detail}`
      );
    }

    const payload = await this.parseJsonResponse<unknown>(res, url);
    if (
      typeof payload !== 'object' ||
      payload === null ||
      Array.isArray(payload) ||
      !Array.isArray((payload as Record<string, unknown>).runs)
    ) {
      throw new RemoteNetworkError(
        'invalid-response',
        `Invalid coverage history response from ${redactUrl(url)}: expected "runs" array`
      );
    }

    return payload as CoverageHistoryData;
  }

  /**
   * Closes any open resources or connections.
   *
   * @returns Resolves when cleanup completes.
   */
  async close(): Promise<void> {
    // No persistent connection to close
  }
}
