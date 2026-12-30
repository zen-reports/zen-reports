import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findBinPath, getShowReportCommand, maybeOpenReport } from '../src/reportLauncher.js';

const mockSpawn = vi.fn();

vi.mock('child_process', () => ({
  spawn: (...args: unknown[]) => mockSpawn(...args),
}));

describe('reportLauncher', () => {
  const tempDirs: string[] = [];
  const origVitestWorkerId = process.env.VITEST_WORKER_ID;

  afterEach(() => {
    vi.restoreAllMocks();
    mockSpawn.mockReset();
    if (origVitestWorkerId === undefined) {
      delete process.env.VITEST_WORKER_ID;
    } else {
      process.env.VITEST_WORKER_ID = origVitestWorkerId;
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('findBinPath resolves bin/zen-reporter.js', () => {
    const binPath = findBinPath();
    expect(binPath).toBeTruthy();
    expect(binPath).toMatch(/zen-reporter\.js$/);
  });

  it('getShowReportCommand returns expected command for each package manager', () => {
    expect(getShowReportCommand('pnpm')).toBe('pnpm zr show');
    expect(getShowReportCommand('yarn')).toBe('yarn zr show');
    expect(getShowReportCommand('bun')).toBe('bunx zr show');
    expect(getShowReportCommand('npm')).toBe('npx zr show');
    expect(getShowReportCommand('pnpm', process.cwd(), true)).toBe('pnpm zr show --remote');
    expect(getShowReportCommand('npm', process.cwd(), true)).toBe('npx zr show --remote');
  });

  it('maybeOpenReport returns false inside a test worker', () => {
    process.env.VITEST_WORKER_ID = '1';
    expect(maybeOpenReport('always', '/tmp/nonexistent', true)).toBe(false);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it('maybeOpenReport respects never and on-failure-only modes', () => {
    delete process.env.VITEST_WORKER_ID;

    expect(maybeOpenReport('never', '/tmp/nonexistent', true)).toBe(false);
    expect(maybeOpenReport('on-failure-only', '/tmp/nonexistent', false)).toBe(false);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it('maybeOpenReport returns false when index.html does not exist', () => {
    delete process.env.VITEST_WORKER_ID;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-launcher-'));
    tempDirs.push(dir);

    expect(maybeOpenReport('always', dir, false)).toBe(false);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it('maybeOpenReport spawns detached server when index.html exists', () => {
    delete process.env.VITEST_WORKER_ID;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-launcher-'));
    tempDirs.push(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>', 'utf8');

    const unref = vi.fn();
    mockSpawn.mockReturnValue({ unref });

    expect(maybeOpenReport('on-failure-only', dir, true)).toBe(true);
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    expect(unref).toHaveBeenCalledTimes(1);
  });

  it('maybeOpenReport spawns in always mode even without failures', () => {
    delete process.env.VITEST_WORKER_ID;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-launcher-'));
    tempDirs.push(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>', 'utf8');

    const unref = vi.fn();
    mockSpawn.mockReturnValue({ unref });

    expect(maybeOpenReport('always', dir, false)).toBe(true);
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    expect(unref).toHaveBeenCalledTimes(1);
  });

  it('maybeOpenReport returns false if spawn throws', () => {
    delete process.env.VITEST_WORKER_ID;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-launcher-'));
    tempDirs.push(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>', 'utf8');

    mockSpawn.mockImplementation(() => {
      throw new Error('spawn failed');
    });

    expect(maybeOpenReport('always', dir, false)).toBe(false);
  });
});
