import { afterAll, expect, test, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveExecutorInfo } from '../src/config/executor.js';

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Creates a unique temporary directory, registered for cleanup in afterAll.
 * @param prefix - Prefix appended to the generated temporary directory name.
 * @returns {string} The path of the newly created temporary directory.
 */
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Clears every executor-related environment variable so resolution falls through to git or OS defaults.
 * @returns {void}
 */
function clearExecutorEnv(): void {
  for (const key of [
    'ZEN_EXECUTOR_NAME',
    'ZEN_EXECUTOR_EMAIL',
    'GITLAB_USER_NAME',
    'GITLAB_USER_EMAIL',
    'GITHUB_ACTOR',
    'BUILD_REQUESTEDFOR',
    'BUILD_REQUESTEDFOREMAIL',
  ]) {
    vi.stubEnv(key, '');
  }
}

test.describe('resolveExecutorInfo', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('prefers ZEN_EXECUTOR_NAME over CI-provided names', () => {
    clearExecutorEnv();
    vi.stubEnv('ZEN_EXECUTOR_NAME', 'Explicit Executor');
    vi.stubEnv('GITLAB_USER_NAME', 'Gitlab User');
    vi.stubEnv('GITHUB_ACTOR', 'Github Actor');
    vi.stubEnv('BUILD_REQUESTEDFOR', 'Build Requester');
    expect(resolveExecutorInfo(process.cwd()).executorName).toBe('Explicit Executor');
  });

  test('falls back from GITLAB_USER_NAME to GITHUB_ACTOR to BUILD_REQUESTEDFOR', () => {
    clearExecutorEnv();
    vi.stubEnv('GITLAB_USER_NAME', 'Gitlab User');
    expect(resolveExecutorInfo(process.cwd()).executorName).toBe('Gitlab User');

    vi.stubEnv('GITLAB_USER_NAME', '');
    vi.stubEnv('GITHUB_ACTOR', 'Github Actor');
    expect(resolveExecutorInfo(process.cwd()).executorName).toBe('Github Actor');

    vi.stubEnv('GITHUB_ACTOR', '');
    vi.stubEnv('BUILD_REQUESTEDFOR', 'Build Requester');
    expect(resolveExecutorInfo(process.cwd()).executorName).toBe('Build Requester');
  });

  test('prefers ZEN_EXECUTOR_EMAIL over CI-provided emails', () => {
    clearExecutorEnv();
    vi.stubEnv('ZEN_EXECUTOR_EMAIL', 'explicit@example.com');
    vi.stubEnv('GITLAB_USER_EMAIL', 'gitlab@example.com');
    vi.stubEnv('BUILD_REQUESTEDFOREMAIL', 'build@example.com');
    expect(resolveExecutorInfo(process.cwd()).executorEmail).toBe('explicit@example.com');

    vi.stubEnv('ZEN_EXECUTOR_EMAIL', '');
    expect(resolveExecutorInfo(process.cwd()).executorEmail).toBe('gitlab@example.com');

    vi.stubEnv('GITLAB_USER_EMAIL', '');
    expect(resolveExecutorInfo(process.cwd()).executorEmail).toBe('build@example.com');
  });

  test('reads name and email from local git config when no environment variables are set', () => {
    clearExecutorEnv();
    const dir = makeTempDir('zen-executor-git-');
    execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Repo Executor'], { cwd: dir });
    execFileSync('git', ['config', 'user.email', 'repo@example.com'], { cwd: dir });

    const info = resolveExecutorInfo(dir);
    expect(info.executorName).toBe('Repo Executor');
    expect(info.executorEmail).toBe('repo@example.com');
  });

  test('falls back to the OS username when git and environment provide nothing', () => {
    clearExecutorEnv();
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    const dir = makeTempDir('zen-executor-no-git-');

    const info = resolveExecutorInfo(dir);
    expect(info.executorName).toBe(os.userInfo().username);
    expect(info.executorEmail).toBeUndefined();
  });
});
