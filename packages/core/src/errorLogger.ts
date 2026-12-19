import * as fs from 'node:fs';
import * as path from 'node:path';

/** Severity level for a `zen-reports` error log entry. */
export type ErrorLogLevel = 'WARN' | 'ERROR' | 'FATAL';

/** Consumer-facing stage label for a `zen-reports` error log entry. */
export type ErrorLogStage =
  | 'Configuration'
  | 'Test Collection'
  | 'Attachment Processing'
  | 'Report Generation'
  | 'Remote Upload';

/** Options for configuring an {@linkcode ErrorLogger} instance. */
export interface ErrorLoggerOptions {
  /** Output directory where the log file is written. */
  outputDir: string;
  /** Whether error logging is enabled. Defaults to `true` unless disabled via `ZEN_REPORTS_ERROR_LOG`. */
  enabled?: boolean;
  /** Maximum log file size in bytes before truncation. Defaults to 5 MB. */
  maxBytes?: number;
  /** Log filename inside `outputDir`. Defaults to `zen-reports-errors.jsonl`. */
  filename?: string;
  /** Optional sanitized metadata included in the run header line. */
  runContext?: Record<string, unknown>;
}

/** Structured JSONL entry written to the error log file. */
export interface ErrorLogEntry {
  ts: string;
  level: ErrorLogLevel | 'INFO';
  stage: ErrorLogStage;
  msg: string;
  stack?: string;
  ctx?: Record<string, unknown>;
}

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_FILENAME = 'zen-reports-errors.jsonl';
const SENSITIVE_KEY_PATTERN =
  /(api[-_]?key|token|secret|password|authorization|auth|credential|private[-_]?key)/i;
const URL_CREDENTIALS_PATTERN = /(https?:\/\/)([^:@/\s]+:[^@/\s]+@)/gi;

/**
 * Redacts embedded `user:pass@` credentials from URLs in a string.
 *
 * @param text - Input string.
 * @returns Sanitized string.
 */
function redactUrlCredentials(text: string): string {
  return text.replace(URL_CREDENTIALS_PATTERN, '$1[REDACTED]@');
}

/**
 * Recursively redacts sensitive keys (e.g. `apiKey`, `accessToken`, `clientSecret`, `password`)
 * from a context value, including nested objects and arrays.
 *
 * @param value - Context value to sanitize.
 * @returns Sanitized copy of the value.
 */
function redactValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value !== null && typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);
    if (Array.isArray(value)) {
      return value.map((item) => redactValue(item, seen));
    }
    return redactSensitiveContext(value as Record<string, unknown>, seen);
  }
  if (typeof value === 'string') {
    return redactUrlCredentials(value);
  }
  return value;
}

/**
 * Recursively redacts sensitive keys (e.g. `apiKey`, `token`, `password`) from a context object.
 *
 * @param obj - Context record to sanitize.
 * @param seen - Internal cycle-tracking set.
 * @returns Sanitized copy of the record.
 */
export function redactSensitiveContext(
  obj: Record<string, unknown>,
  seen: WeakSet<object> = new WeakSet()
): Record<string, unknown> {
  seen.add(obj);
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      result[key] = '[REDACTED]';
    } else {
      result[key] = redactValue(value, seen);
    }
  }
  return result;
}

/**
 * Resolves whether error logging is enabled from config and `ZEN_REPORTS_ERROR_LOG`.
 *
 * @param configValue - Optional boolean from `ZenReporterOptions.errorLog`.
 * @returns `true` if error logging should be active, `false` otherwise.
 */
export function resolveErrorLogEnabled(configValue?: boolean): boolean {
  const envVal = process.env.ZEN_REPORTS_ERROR_LOG?.trim().toLowerCase();
  if (envVal === 'false' || envVal === '0' || envVal === 'no') {
    return false;
  }
  if (envVal === 'true' || envVal === '1' || envVal === 'yes') {
    return true;
  }
  return configValue ?? true;
}

/**
 * Extracts a formatted stack trace (including `cause` chain) from an unknown error value.
 *
 * @param error - Unknown thrown or caught value.
 * @returns Formatted stack trace string, or `undefined` if none is available.
 */
export function formatErrorStack(error: unknown): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  const parts: string[] = [];
  let current: unknown = error;
  let depth = 0;
  while (current instanceof Error && depth < 5) {
    const header = depth === 0 ? '' : 'Caused by: ';
    parts.push(`${header}${current.stack ?? `${current.name}: ${current.message}`}`);
    current = (current as Error & { cause?: unknown }).cause;
    depth++;
  }
  return parts.join('\n');
}

/**
 * Lazy, per-run JSONL error logger for `zen-reports`.
 *
 * Creates `<outputDir>/zen-reports-errors.jsonl` only when the first warning/error
 * is recorded, overwrites any previous run's log, caps total size, and never
 * throws on filesystem errors.
 */
export class ErrorLogger {
  private readonly filePath: string;
  private readonly enabled: boolean;
  private readonly maxBytes: number;
  private readonly runContext: Record<string, unknown>;
  private initialized = false;
  private truncated = false;
  private bytesWritten = 0;
  private warningCount = 0;
  private errorCount = 0;

  /**
   * Creates a new {@linkcode ErrorLogger}.
   *
   * @param options - Logger configuration options.
   */
  constructor(options: ErrorLoggerOptions) {
    this.enabled = resolveErrorLogEnabled(options.enabled);
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    const safeFilename = path.basename(options.filename ?? DEFAULT_FILENAME) || DEFAULT_FILENAME;
    this.filePath = path.join(options.outputDir, safeFilename);
    this.runContext = options.runContext ? redactSensitiveContext(options.runContext) : {};
  }

  /**
   * Returns the resolved path to the JSONL error log file.
   *
   * @returns Absolute or relative path to the log file.
   */
  getLogFilePath(): string {
    return this.filePath;
  }

  /**
   * Returns the total number of warning and error entries written in this run.
   *
   * @returns Number of logged entries.
   */
  getErrorCount(): number {
    return this.warningCount + this.errorCount;
  }

  /**
   * Returns whether at least one warning/error entry was written.
   *
   * @returns `true` if one or more entries were logged.
   */
  hasErrors(): boolean {
    return this.warningCount + this.errorCount > 0 || this.truncated;
  }

  /**
   * Returns a concise, consumer-facing summary line for console output, or `null` if nothing was written.
   *
   * @returns Summary string or `null`.
   */
  getSummaryLine(): string | null {
    if (!this.enabled || !this.hasErrors()) {
      return null;
    }
    const parts: string[] = [];
    if (this.errorCount > 0) {
      parts.push(`${this.errorCount} ${this.errorCount === 1 ? 'error' : 'errors'}`);
    }
    if (this.warningCount > 0) {
      parts.push(`${this.warningCount} ${this.warningCount === 1 ? 'warning' : 'warnings'}`);
    }
    if (parts.length === 0) {
      return `⚠ zen-reports logged truncated output to ${this.filePath}`;
    }
    return `⚠ zen-reports logged ${parts.join(' and ')} to ${this.filePath}`;
  }

  /**
   * Logs a warning, error, or fatal event to the JSONL file.
   *
   * @param level - Severity level (`WARN`, `ERROR`, or `FATAL`).
   * @param stage - Consumer-facing stage where the issue occurred.
   * @param message - Human-readable description of the issue.
   * @param error - Optional error object or unknown thrown value for stack extraction.
   * @param ctx - Optional structured context metadata.
   * @returns {void}
   */
  log(
    level: ErrorLogLevel,
    stage: ErrorLogStage,
    message: string,
    error?: unknown,
    ctx?: Record<string, unknown>
  ): void {
    if (!this.enabled || this.truncated) {
      return;
    }

    try {
      const entry: ErrorLogEntry = {
        ts: new Date().toISOString(),
        level,
        stage,
        msg: redactUrlCredentials(message),
      };

      const stack = formatErrorStack(error);
      if (stack) {
        entry.stack = stack;
      }

      const mergedCtx =
        error !== undefined && !(error instanceof Error)
          ? { ...ctx, rawError: String(error) }
          : ctx;

      if (mergedCtx) {
        entry.ctx = redactSensitiveContext(mergedCtx);
      }

      if (this.writeEntry(entry)) {
        if (level === 'WARN') {
          this.warningCount++;
        } else {
          this.errorCount++;
        }
      }
    } catch (logError) {
      console.error('[zen-reports] Failed to log error entry:', logError);
    }
  }

  /**
   * Writes a single JSONL entry, initializing the file with a run header on first write.
   *
   * @param entry - Structured log entry to serialize and append.
   * @returns `true` if the entry was written, `false` if truncated or write failed.
   */
  private writeEntry(entry: ErrorLogEntry): boolean {
    try {
      if (!this.initialized) {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        const header: ErrorLogEntry = {
          ts: new Date().toISOString(),
          level: 'INFO',
          stage: 'Configuration',
          msg: 'zen-reports error log initialized',
          ctx: {
            nodeVersion: process.version,
            platform: process.platform,
            arch: process.arch,
            ...this.runContext,
          },
        };
        const headerLine = `${JSON.stringify(header)}\n`;
        fs.writeFileSync(this.filePath, headerLine, { encoding: 'utf8', flag: 'w' });
        this.bytesWritten = Buffer.byteLength(headerLine, 'utf8');
        this.initialized = true;
      }

      const line = `${JSON.stringify(entry)}\n`;
      const lineBytes = Buffer.byteLength(line, 'utf8');

      if (this.bytesWritten + lineBytes > this.maxBytes) {
        this.truncated = true;
        const truncEntry: ErrorLogEntry = {
          ts: new Date().toISOString(),
          level: 'WARN',
          stage: 'Configuration',
          msg: '[TRUNCATED: log size limit reached]',
        };
        fs.appendFileSync(this.filePath, `${JSON.stringify(truncEntry)}\n`, 'utf8');
        return false;
      }

      fs.appendFileSync(this.filePath, line, 'utf8');
      this.bytesWritten += lineBytes;
      return true;
    } catch (fsError) {
      // Never crash the test run or report generation if writing the log file fails.
      console.error(`[zen-reports] Failed to write error log to ${this.filePath}:`, fsError);
      return false;
    }
  }
}

/** Minimal resolved config shape needed to initialize a reporter {@linkcode ErrorLogger}. */
export interface ReporterErrorLoggerConfig {
  outputDir: string;
  errorLog?: boolean;
  projectName?: string;
  testEnvironment?: string;
  configWarnings?: string[];
  configErrors?: string[];
}

/**
 * Creates an {@linkcode ErrorLogger} for a test runner reporter and logs any startup
 * `configWarnings` and `configErrors`.
 *
 * @param config - Resolved reporter configuration.
 * @param runner - Runner identifier (e.g. `'playwright'`, `'vitest'`).
 * @returns Initialized {@linkcode ErrorLogger} instance.
 */
export function createReporterErrorLogger(
  config: ReporterErrorLoggerConfig,
  runner: string
): ErrorLogger {
  const logger = new ErrorLogger({
    outputDir: config.outputDir,
    enabled: config.errorLog,
    runContext: {
      runner,
      projectName: config.projectName,
      testEnvironment: config.testEnvironment,
    },
  });

  if (config.configWarnings?.length) {
    for (const warning of config.configWarnings) {
      logger.log('WARN', 'Configuration', warning);
    }
  }

  if (config.configErrors?.length) {
    for (const configError of config.configErrors) {
      logger.log('FATAL', 'Configuration', configError);
    }
  }

  return logger;
}

const NOTICE_PREFIX_RE = /^(info|warning|error):\s*/i;
const REMOTE_NOTICE_RE = /\b(remote|upload)\b/i;

/**
 * Logs `systemNotices` to an {@linkcode ErrorLogger}, respecting `info:` / `warning:` / `error:`
 * severity prefixes (skipping `info:` notices) and attributing remote/upload notices to `'Remote Upload'`.
 *
 * @param logger - Target {@linkcode ErrorLogger} instance.
 * @param notices - Array of system notice strings.
 * @returns {void}
 */
export function logSystemNotices(logger: ErrorLogger | undefined, notices?: string[]): void {
  if (!logger || !notices?.length) {
    return;
  }
  for (const notice of notices) {
    const match = NOTICE_PREFIX_RE.exec(notice);
    const prefix = match?.[1]?.toLowerCase();
    if (prefix === 'info') {
      continue;
    }
    const level: ErrorLogLevel = prefix === 'error' ? 'ERROR' : 'WARN';
    const stage: ErrorLogStage = REMOTE_NOTICE_RE.test(notice)
      ? 'Remote Upload'
      : 'Report Generation';
    logger.log(level, stage, notice);
  }
}
