import { execFileSync } from 'child_process';
import * as os from 'os';

/**
 * Resolves the name and email of the person or CI actor executing the test run.
 * Checks explicit env vars, CI environment variables, git config, and OS user info.
 *
 * @param cwd - Working directory used when querying git config.
 * @returns An object containing `executorName` and `executorEmail` if available.
 */
export function resolveExecutorInfo(cwd: string): {
  executorName?: string;
  executorEmail?: string;
} {
  const runGitConfig = (key: string): string | undefined => {
    try {
      // execFileSync avoids spawning a shell; the key is passed as a literal argv entry.
      const value = execFileSync('git', ['config', key], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      return value || undefined;
    } catch {
      return undefined;
    }
  };

  const envName =
    process.env.ZEN_EXECUTOR_NAME?.trim() ||
    process.env.GITLAB_USER_NAME?.trim() ||
    process.env.GITHUB_ACTOR?.trim() ||
    process.env.BUILD_REQUESTEDFOR?.trim();

  const envEmail =
    process.env.ZEN_EXECUTOR_EMAIL?.trim() ||
    process.env.GITLAB_USER_EMAIL?.trim() ||
    process.env.BUILD_REQUESTEDFOREMAIL?.trim();

  const executorName = envName || runGitConfig('user.name') || os.userInfo().username || undefined;
  const executorEmail = envEmail || runGitConfig('user.email') || undefined;

  return { executorName, executorEmail };
}
