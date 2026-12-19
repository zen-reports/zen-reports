import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createReporterErrorLogger,
  ErrorLogger,
  logSystemNotices,
  resolveErrorLogEnabled,
} from '../src/errorLogger.js';

describe('ErrorLogger', () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-error-log-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    delete process.env.ZEN_REPORTS_ERROR_LOG;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not create a log file when no errors are logged', () => {
    const dir = makeTempDir();
    const logger = new ErrorLogger({ outputDir: dir });

    expect(logger.hasErrors()).toBe(false);
    expect(logger.getSummaryLine()).toBeNull();
    expect(fs.existsSync(logger.getLogFilePath())).toBe(false);
  });

  it('lazily creates JSONL log with run header and structured entries', () => {
    const dir = makeTempDir();
    const logger = new ErrorLogger({
      outputDir: dir,
      runContext: { runner: 'vitest', projectName: 'Demo' },
    });

    const cause = new Error('ECONNREFUSED');
    const err = new Error('Upload failed', { cause });
    logger.log('ERROR', 'Remote Upload', 'Failed to upload report', err, { status: 503 });

    expect(logger.hasErrors()).toBe(true);
    expect(logger.getErrorCount()).toBe(1);
    expect(logger.getSummaryLine()).toBe(
      `⚠ zen-reports logged 1 error to ${path.join(dir, 'zen-reports-errors.jsonl')}`
    );

    const lines = fs
      .readFileSync(logger.getLogFilePath(), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      level: 'INFO',
      stage: 'Configuration',
      msg: 'zen-reports error log initialized',
      ctx: { runner: 'vitest', projectName: 'Demo' },
    });
    expect(lines[1]).toMatchObject({
      level: 'ERROR',
      stage: 'Remote Upload',
      msg: 'Failed to upload report',
      ctx: { status: 503 },
    });
    expect(lines[1].stack).toContain('Upload failed');
    expect(lines[1].stack).toContain('Caused by: Error: ECONNREFUSED');
  });

  it('overwrites previous run log on new instance', () => {
    const dir = makeTempDir();
    const first = new ErrorLogger({ outputDir: dir });
    first.log('WARN', 'Configuration', 'first run warning');

    const second = new ErrorLogger({ outputDir: dir });
    second.log('ERROR', 'Report Generation', 'second run error');

    const content = fs.readFileSync(second.getLogFilePath(), 'utf8');
    expect(content).not.toContain('first run warning');
    expect(content).toContain('second run error');
  });

  it('truncates when maxBytes is exceeded', () => {
    const dir = makeTempDir();
    const logger = new ErrorLogger({ outputDir: dir, maxBytes: 300 });

    logger.log('ERROR', 'Report Generation', 'a'.repeat(400));
    logger.log('ERROR', 'Report Generation', 'should not appear');

    const content = fs.readFileSync(logger.getLogFilePath(), 'utf8');
    expect(content).toContain('[TRUNCATED: log size limit reached]');
    expect(content).not.toContain('should not appear');
  });

  it('respects disabled config and ZEN_REPORTS_ERROR_LOG env var', () => {
    const dir = makeTempDir();
    const disabled = new ErrorLogger({ outputDir: dir, enabled: false });
    disabled.log('ERROR', 'Configuration', 'ignored');
    expect(fs.existsSync(disabled.getLogFilePath())).toBe(false);
    expect(disabled.getSummaryLine()).toBeNull();

    process.env.ZEN_REPORTS_ERROR_LOG = 'false';
    expect(resolveErrorLogEnabled(true)).toBe(false);

    process.env.ZEN_REPORTS_ERROR_LOG = 'true';
    expect(resolveErrorLogEnabled(false)).toBe(true);
  });

  it('redacts sensitive keys and guards filename against path traversal', () => {
    const dir = makeTempDir();
    const logger = new ErrorLogger({
      outputDir: dir,
      filename: '../../outside.jsonl',
      runContext: { apiKey: 'secret-123', projectName: 'Demo' },
    });

    expect(logger.getLogFilePath()).toBe(path.join(dir, 'outside.jsonl'));
    logger.log('ERROR', 'Remote Upload', 'Auth failed', 'raw-err', {
      token: 'tok-abc',
      nested: { password: 'pw' },
      status: 401,
    });

    const lines = fs
      .readFileSync(logger.getLogFilePath(), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

    expect(lines[0].ctx).toMatchObject({ apiKey: '[REDACTED]', projectName: 'Demo' });
    expect(lines[1].ctx).toEqual({
      token: '[REDACTED]',
      nested: { password: '[REDACTED]' },
      status: 401,
      rawError: 'raw-err',
    });
  });

  it('createReporterErrorLogger logs config warnings and errors', () => {
    const dir = makeTempDir();
    const logger = createReporterErrorLogger(
      {
        outputDir: dir,
        projectName: 'Demo',
        configWarnings: ['Deprecated option'],
        configErrors: ['Missing API key'],
      },
      'vitest'
    );

    expect(logger.getErrorCount()).toBe(2);
    expect(logger.getSummaryLine()).toBe(
      `⚠ zen-reports logged 1 error and 1 warning to ${logger.getLogFilePath()}`
    );
    const content = fs.readFileSync(logger.getLogFilePath(), 'utf8');
    expect(content).toContain('Deprecated option');
    expect(content).toContain('Missing API key');
  });

  it('logSystemNotices filters info, maps severity, and attributes Remote Upload stage', () => {
    const dir = makeTempDir();
    const logger = new ErrorLogger({ outputDir: dir });

    logSystemNotices(logger, [
      'info:Database vacuum completed.',
      'warning:Remote history ingestion failed.',
      'error:Report bundle corrupted.',
    ]);

    expect(logger.getErrorCount()).toBe(2);
    expect(logger.getSummaryLine()).toBe(
      `⚠ zen-reports logged 1 error and 1 warning to ${logger.getLogFilePath()}`
    );

    const lines = fs
      .readFileSync(logger.getLogFilePath(), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatchObject({ level: 'WARN', stage: 'Remote Upload' });
    expect(lines[2]).toMatchObject({ level: 'ERROR', stage: 'Report Generation' });
  });

  it('redacts arrays, broadened keys, and URL credentials in msg', () => {
    const dir = makeTempDir();
    const logger = new ErrorLogger({ outputDir: dir });

    logger.log(
      'ERROR',
      'Remote Upload',
      'Failed fetching https://user:pass@example.com/api',
      undefined,
      {
        clientSecret: 'sec',
        items: [{ accessToken: 'tok-1' }],
      }
    );

    const lines = fs
      .readFileSync(logger.getLogFilePath(), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

    expect(lines[1].msg).toBe('Failed fetching https://[REDACTED]@example.com/api');
    expect(lines[1].ctx).toEqual({
      clientSecret: '[REDACTED]',
      items: [{ accessToken: '[REDACTED]' }],
    });
  });

  it('never throws on circular ctx or throwing getters', () => {
    const dir = makeTempDir();
    const logger = new ErrorLogger({ outputDir: dir });

    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    expect(() =>
      logger.log('ERROR', 'Report Generation', 'Circular ctx', undefined, circular)
    ).not.toThrow();

    const throwingCtx = Object.defineProperty({}, 'boom', {
      enumerable: true,
      get() {
        throw new Error('getter exploded');
      },
    });
    expect(() =>
      logger.log('ERROR', 'Report Generation', 'Throwing getter', undefined, throwingCtx)
    ).not.toThrow();

    const lines = fs
      .readFileSync(logger.getLogFilePath(), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines[1].ctx).toEqual({ ok: true, self: '[Circular]' });
  });
});
