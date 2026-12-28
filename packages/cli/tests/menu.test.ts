import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockConfirm = vi.fn();
const mockLogInfo = vi.fn();
const mockHandleHistory = vi.fn();

vi.mock('@clack/prompts', () => ({
  confirm: mockConfirm,
  isCancel: (val: unknown) => typeof val === 'symbol',
  log: {
    info: mockLogInfo,
    warn: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
  select: vi.fn(),
  text: vi.fn(),
  spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
  intro: vi.fn(),
  outro: vi.fn(),
}));

vi.mock('../bin/commands/history.js', () => ({
  handleHistory: mockHandleHistory,
}));

const tempDirs: string[] = [];

/**
 * Creates an isolated temporary workspace directory removed after each test.
 *
 * @returns Absolute path to the temporary directory.
 */
function makeWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'zen-menu-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.clearAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('menu local history helpers', () => {
  it('detectLocalHistory distinguishes empty, legacy JSONL, and SQLite workspaces', async () => {
    const { detectLocalHistory } = await import('../bin/commands/menu.js');
    const cwd = makeWorkspace();

    expect(detectLocalHistory(cwd, 'zen-report')).toEqual({
      hasDb: false,
      hasLegacyJsonl: false,
      hasLocal: false,
    });

    mkdirSync(join(cwd, 'zen-report', 'runs'), { recursive: true });
    writeFileSync(join(cwd, 'zen-report', 'runs', 'run-1.jsonl'), '{}\n');
    expect(detectLocalHistory(cwd, 'zen-report')).toEqual({
      hasDb: false,
      hasLegacyJsonl: true,
      hasLocal: true,
    });

    writeFileSync(join(cwd, 'zen-report', 'history.db'), '');
    expect(detectLocalHistory(cwd, 'zen-report')).toEqual({
      hasDb: true,
      hasLegacyJsonl: false,
      hasLocal: true,
    });
  });

  it('ensureLocalDbOrPromptMigrate allows action when history.db exists or no legacy JSONL exists', async () => {
    const { ensureLocalDbOrPromptMigrate } = await import('../bin/commands/menu.js');
    const cwd = makeWorkspace();

    expect(await ensureLocalDbOrPromptMigrate(cwd, 'zen-report', 'Clean History')).toBe(true);
    expect(mockConfirm).not.toHaveBeenCalled();

    mkdirSync(join(cwd, 'zen-report'), { recursive: true });
    writeFileSync(join(cwd, 'zen-report', 'history.db'), '');
    expect(await ensureLocalDbOrPromptMigrate(cwd, 'zen-report', 'Clean History')).toBe(true);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('ensureLocalDbOrPromptMigrate returns false when user declines migration', async () => {
    const { ensureLocalDbOrPromptMigrate } = await import('../bin/commands/menu.js');
    const cwd = makeWorkspace();
    mkdirSync(join(cwd, 'zen-report', 'runs'), { recursive: true });
    writeFileSync(join(cwd, 'zen-report', 'runs', 'run-1.jsonl'), '{}\n');

    mockConfirm.mockResolvedValueOnce(false);
    expect(await ensureLocalDbOrPromptMigrate(cwd, 'zen-report', 'Generate Report')).toBe(false);
    expect(mockHandleHistory).not.toHaveBeenCalled();
    expect(mockLogInfo).toHaveBeenCalledWith(expect.stringContaining('Skipped Generate Report'));
  });

  it('ensureLocalDbOrPromptMigrate runs migrate (with optional --clean) and proceeds once history.db exists', async () => {
    const { ensureLocalDbOrPromptMigrate } = await import('../bin/commands/menu.js');
    const cwd = makeWorkspace();
    mkdirSync(join(cwd, 'zen-report', 'runs'), { recursive: true });
    writeFileSync(join(cwd, 'zen-report', 'runs', 'run-1.jsonl'), '{}\n');

    mockConfirm.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    mockHandleHistory.mockImplementationOnce(async () => {
      writeFileSync(join(cwd, 'zen-report', 'history.db'), '');
    });

    expect(await ensureLocalDbOrPromptMigrate(cwd, 'zen-report', 'Vacuum Database')).toBe(true);
    expect(mockHandleHistory).toHaveBeenCalledWith(['migrate', '--clean'], cwd);
  });

  it('ensureLocalDbOrPromptMigrate stops when user cancels the cleanup prompt', async () => {
    const { ensureLocalDbOrPromptMigrate } = await import('../bin/commands/menu.js');
    const cwd = makeWorkspace();
    mkdirSync(join(cwd, 'zen-report', 'runs'), { recursive: true });
    writeFileSync(join(cwd, 'zen-report', 'runs', 'run-1.jsonl'), '{}\n');

    mockConfirm.mockResolvedValueOnce(true).mockResolvedValueOnce(Symbol('cancel'));
    expect(await ensureLocalDbOrPromptMigrate(cwd, 'zen-report', 'Upload')).toBe(false);
    expect(mockHandleHistory).not.toHaveBeenCalled();
  });
});
