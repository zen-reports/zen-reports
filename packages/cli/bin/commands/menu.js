import { existsSync, readdirSync } from 'fs';
import { resolve } from 'path';
import * as clack from '@clack/prompts';
import pc from 'picocolors';
import { getReportOutputDir, pingRemoteHealth, resolveRemoteHistoryConfig } from './common.js';
import { handleEnv } from './env.js';
import { printHelp } from './help.js';
import { handleHistory } from './history.js';
import { handleShow } from './show.js';
import { handleSummary } from './summary.js';

/**
 * Handles the interactive Clean sub-flow.
 *
 * @param {string} cwd - Working directory.
 * @returns {Promise<void>}
 */
async function interactiveCleanMenu(cwd) {
  const cleanType = await clack.select({
    message: `Select cleanup mode: ${pc.dim('(Esc to go back)')}`,
    options: [
      {
        value: 'select',
        label: 'Select from List',
        hint: 'Browse runs table and pick Sr. No.(s) to delete',
      },
      {
        value: 'keep',
        label: 'Keep Latest N Runs',
        hint: 'Retain latest N runs, delete older ones',
      },
      { value: 'recent', label: 'Delete Recent N Runs', hint: 'Delete the most recent N runs' },
      {
        value: 'all',
        label: 'Delete All Runs',
        hint: 'Wipe all historical test runs and attachments',
      },
      { value: 'cancel', label: '← Cancel', hint: 'Return to history menu' },
    ],
  });

  if (clack.isCancel(cleanType) || cleanType === 'cancel') {
    return;
  }

  if (cleanType === 'select') {
    await handleHistory(['clean'], cwd);
  } else if (cleanType === 'keep') {
    const count = await clack.text({
      message: `How many latest runs to retain? ${pc.dim('(Esc to go back)')}`,
      initialValue: '25',
      validate: (val) => {
        const num = parseInt(val, 10);
        if (isNaN(num) || num <= 0) return 'Please enter a positive integer.';
      },
    });
    if (clack.isCancel(count)) return;
    await handleHistory(['clean', '--keep', count], cwd);
  } else if (cleanType === 'recent') {
    const count = await clack.text({
      message: `How many recent runs to delete? ${pc.dim('(Esc to go back)')}`,
      initialValue: '1',
      validate: (val) => {
        const num = parseInt(val, 10);
        if (isNaN(num) || num <= 0) return 'Please enter a positive integer.';
      },
    });
    if (clack.isCancel(count)) return;
    await handleHistory(['clean', '--recent', count], cwd);
  } else if (cleanType === 'all') {
    const sure = await clack.confirm({
      message: `${pc.red('Are you sure you want to delete ALL historical runs? This cannot be undone!')} ${pc.dim('(Esc to go back)')}`,
      initialValue: false,
    });
    if (clack.isCancel(sure) || !sure) {
      clack.log.info('Cleanup cancelled.');
      return;
    }
    await handleHistory(['clean', '--all'], cwd);
  }
}

/**
 * Resolves the project scope for remote history queries in the interactive menu.
 * Uses the configured projectId (history.projectId or ZEN_PROJECT_ID) without
 * prompting when present; otherwise lists projects visible to the API key,
 * auto-selects when exactly one exists, and prompts once when multiple are
 * visible. The resolved choice is cached for the menu session.
 *
 * @param {string} cwd - Working directory.
 * @param {string} historyDir - Report output directory name used to resolve the remote config.
 * @param {string | undefined} configuredProjectId - Project ID from Zen config or env var, when set.
 * @param {{ value: string | undefined, resolved: boolean }} cache - Session scope cache mutated in place.
 * @returns {Promise<string | null>} Selected project ID ('' for all projects), or null when the user cancels.
 */
async function resolveRemoteProjectScope(cwd, historyDir, configuredProjectId, cache) {
  if (configuredProjectId) return configuredProjectId;
  if (cache.resolved) return cache.value;

  const remoteConfig = resolveRemoteHistoryConfig(cwd, historyDir);
  if (!remoteConfig) return null;

  const { RemoteHistoryStore } = await import('../../dist/index.js');
  const remoteStore = new RemoteHistoryStore({ ...remoteConfig, outputDir: historyDir });
  let projects = [];
  try {
    projects = await remoteStore.getProjects();
  } catch {
    /* proceed unscoped; handleHistory surfaces the real error */
  } finally {
    await remoteStore.close();
  }

  if (projects.length === 0) {
    cache.value = '';
    cache.resolved = true;
    return '';
  }

  if (projects.length === 1) {
    cache.value = projects[0].projectId;
    cache.resolved = true;
    return cache.value;
  }

  const choice = await clack.select({
    message: `Scope remote history to a project: ${pc.dim('(Esc to go back)')}`,
    options: [
      {
        value: '',
        label: 'All projects',
        hint: 'Query runs across every project visible to the API key',
      },
      ...projects.map((pr) => ({
        value: pr.projectId,
        label: pr.projectName || pr.projectId,
        hint: `${pr.runCount} run(s) · last run ${pr.lastRunStatus}`,
      })),
    ],
  });
  if (clack.isCancel(choice)) return null;
  cache.value = choice;
  cache.resolved = true;
  return choice;
}

/**
 * Interactively checks remote server availability by pinging the server's
 * health endpoint with a user-supplied timeout, reporting the HTTP status and
 * round-trip latency so slow-but-working servers stay distinguishable from
 * unreachable ones.
 *
 * @param {string} rawServerUrl - Base URL of the remote Zen server (trailing slashes are tolerated).
 * @returns {Promise<void>}
 */
async function checkRemoteServerAvailability(rawServerUrl) {
  const serverUrl = rawServerUrl.replace(/\/+$/, '');
  const timeoutInput = await clack.text({
    message: `Expected response timeout in seconds: ${pc.dim('(Esc to go back)')}`,
    initialValue: '5',
    validate: (val) => {
      const num = parseInt(val, 10);
      if (isNaN(num) || num <= 0) return 'Please enter a positive integer.';
      if (num > 300) return 'Please enter a timeout of 300 seconds or less.';
    },
  });
  if (clack.isCancel(timeoutInput)) return;

  const timeoutMs = parseInt(timeoutInput, 10) * 1000;
  const result = await pingRemoteHealth(rawServerUrl, timeoutMs);
  if (result.ok) {
    clack.log.success(
      `Remote server available at ${serverUrl} (HTTP ${result.status}, ${result.elapsedMs}ms).`
    );
  } else if (result.timedOut) {
    clack.log.warn(`Remote server did not respond within ${timeoutInput}s at ${serverUrl}.`);
  } else if (result.status !== null) {
    clack.log.warn(
      `Remote server responded with HTTP ${result.status} at ${serverUrl} (${result.elapsedMs}ms).`
    );
  } else {
    clack.log.warn(`Remote server unreachable at ${serverUrl}: ${result.error}`);
  }
}

/**
 * Checks whether local SQLite history or legacy JSONL run files exist on disk.
 *
 * @param {string} cwd - Working directory.
 * @param {string} historyDir - Report output directory name.
 * @returns {{ hasDb: boolean, hasLegacyJsonl: boolean, hasLocal: boolean }} Local history presence flags.
 */
export function detectLocalHistory(cwd, historyDir) {
  const hasDb = existsSync(resolve(cwd, historyDir, 'history.db'));
  let hasLegacyJsonl = false;
  if (!hasDb) {
    try {
      hasLegacyJsonl = readdirSync(resolve(cwd, historyDir, 'runs')).some((f) =>
        f.endsWith('.jsonl')
      );
    } catch {
      /* runs dir missing */
    }
  }
  return { hasDb, hasLegacyJsonl, hasLocal: hasDb || hasLegacyJsonl };
}

/**
 * Ensures `history.db` exists before running a non-auto-migrating local action.
 * When only legacy JSONL run files are present, prompts the user to migrate them
 * to SQLite first while keeping the underlying CLI subcommands `autoMigrate: false`.
 *
 * @param {string} cwd - Working directory.
 * @param {string} historyDir - Report output directory name.
 * @param {string} actionLabel - Human-readable label for the requested action.
 * @returns {Promise<boolean>} True when the action may proceed, false when cancelled or declined.
 */
export async function ensureLocalDbOrPromptMigrate(cwd, historyDir, actionLabel) {
  const { hasDb, hasLegacyJsonl } = detectLocalHistory(cwd, historyDir);
  if (hasDb || !hasLegacyJsonl) {
    return true;
  }

  const shouldMigrate = await clack.confirm({
    message: `Legacy JSONL runs found, but "${historyDir}/history.db" does not exist yet. Migrate to SQLite before running ${actionLabel}? ${pc.dim('(Esc to go back)')}`,
    initialValue: true,
  });
  if (clack.isCancel(shouldMigrate) || !shouldMigrate) {
    clack.log.info(
      `Skipped ${actionLabel}. Run "Migrate JSONL" first to create ${historyDir}/history.db.`
    );
    return false;
  }

  const cleanChoice = await clack.confirm({
    message: `Delete source JSONL files after successful migration? ${pc.dim('(Esc to go back)')}`,
    initialValue: false,
  });
  if (clack.isCancel(cleanChoice)) {
    return false;
  }

  await handleHistory(cleanChoice ? ['migrate', '--clean'] : ['migrate'], cwd);
  return detectLocalHistory(cwd, historyDir).hasDb;
}

/**
 * Handles the interactive History submenu.
 *
 * @param {string} cwd - Working directory.
 * @returns {Promise<void>}
 */
async function interactiveHistoryMenu(cwd) {
  const historyDir = getReportOutputDir();
  const remoteConfig = resolveRemoteHistoryConfig(cwd, historyDir);
  const hasRemote = Boolean(remoteConfig);
  // The configured history mode drives the default source: remote mode with
  // resolvable credentials opens the menu on Remote; otherwise Local.
  let useLocal = !hasRemote;
  // Configured project scope (history.projectId / ZEN_PROJECT_ID) skips the project prompt.
  const configuredProjectId = remoteConfig?.projectId || process.env.ZEN_PROJECT_ID || undefined;
  // Remote project scope resolved this session, cached to avoid re-prompting.
  const scopeCache = { value: undefined, resolved: false };

  /**
   * Builds remote query args (--remote plus the project scope) for the active source,
   * resolving the project scope once per session.
   *
   * @returns {Promise<string[] | null>} Remote query args (empty when the active source is Local), or null when the user cancels the scope prompt.
   */
  const remoteQueryArgs = async () => {
    if (useLocal) return [];
    const projectId = await resolveRemoteProjectScope(
      cwd,
      historyDir,
      configuredProjectId,
      scopeCache
    );
    if (projectId === null) return null;
    return ['--remote', ...(projectId ? ['--project', projectId] : [])];
  };

  while (true) {
    // Re-check local history availability each turn so migrations or cleanup reflect immediately.
    const { hasLocal } = detectLocalHistory(cwd, historyDir);
    if (useLocal && !hasLocal && hasRemote) {
      useLocal = false;
    }
    const sourceLabel = useLocal ? 'Local' : 'Remote';
    // Show the active remote project scope in the menu header once known.
    let scopeNote = '';
    if (!useLocal) {
      if (configuredProjectId) {
        scopeNote = pc.dim(` — scope: ${configuredProjectId}`);
      } else if (scopeCache.resolved) {
        scopeNote = pc.dim(` — scope: ${scopeCache.value || 'all projects'}`);
      }
    }
    const action = await clack.select({
      message: `History Options (${pc.cyan(`Source: ${sourceLabel}`)}${scopeNote}): ${pc.dim('(Esc to go back)')}`,
      options: [
        ...(hasRemote && hasLocal
          ? [
              {
                value: 'toggle-source',
                label: 'Switch Source',
                hint: useLocal
                  ? 'Currently Local — switch to Remote'
                  : 'Currently Remote — switch to Local',
              },
            ]
          : []),
        ...(hasRemote
          ? [
              {
                value: 'check-server',
                label: 'Check Server Availability',
                hint: 'Ping the remote server health endpoint with a custom timeout',
              },
            ]
          : []),
        {
          value: 'runs',
          label: 'Runs',
          hint: useLocal
            ? 'Show historic test runs'
            : 'Show historic test runs from the remote server',
        },
        {
          value: 'flaky',
          label: 'Flaky Tests',
          hint: 'Tests that passed in some runs and failed in others',
        },
        {
          value: 'regressions',
          label: 'Regressions',
          hint: 'Tests that passed previously and failed in latest',
        },
        {
          value: 'slow',
          label: 'Slow Tests',
          hint: 'Top slowest test executions across runs',
        },
        {
          value: 'files',
          label: 'Spec Files',
          hint: 'Cross-run metrics grouped by spec file',
        },
        { value: 'tests', label: 'Tests', hint: 'Cross-run metrics per test case' },
        {
          value: 'trends',
          label: 'Trends',
          hint: 'Pass rate and duration trends over time',
        },
        {
          value: 'report',
          label: 'Generate Report',
          hint: useLocal
            ? 'Build aggregate history.json for report viewer'
            : 'Build history.json from the remote server',
        },
        {
          value: 'upload',
          label: 'Upload',
          hint: 'Upload local fallback runs to remote server',
        },
        {
          value: 'clean',
          label: 'Clean History',
          hint: 'Interactive cleanup of old or selected test runs',
        },
        {
          value: 'vacuum',
          label: 'Vacuum Database',
          hint: 'Reclaim unused disk space in history.db',
        },
        {
          value: 'migrate',
          label: 'Migrate JSONL',
          hint: 'Migrate legacy .jsonl runs into SQLite',
        },
        { value: 'back', label: '← Back', hint: 'Return to main menu' },
      ],
    });

    if (clack.isCancel(action) || action === 'back') {
      break;
    }

    console.log();

    try {
      if (action === 'toggle-source') {
        useLocal = !useLocal;
        continue;
      } else if (action === 'runs') {
        const remoteArgs = await remoteQueryArgs();
        if (remoteArgs === null) continue;
        await handleHistory(['runs', '--interactive', ...remoteArgs], cwd);
      } else if (action === 'upload') {
        if (!(await ensureLocalDbOrPromptMigrate(cwd, historyDir, 'Upload'))) continue;
        await handleHistory(['upload'], cwd);
      } else if (action === 'check-server') {
        await checkRemoteServerAvailability(remoteConfig.serverUrl);
      } else if (action === 'flaky') {
        const remoteArgs = await remoteQueryArgs();
        if (remoteArgs === null) continue;
        await handleHistory(['flaky', '--interactive', ...remoteArgs], cwd);
      } else if (action === 'regressions') {
        const remoteArgs = await remoteQueryArgs();
        if (remoteArgs === null) continue;
        await handleHistory(['regressions', '--interactive', ...remoteArgs], cwd);
      } else if (action === 'slow') {
        const limitInput = await clack.text({
          message: `Number of slow tests to display: ${pc.dim('(Esc to go back)')}`,
          initialValue: '10',
          validate: (val) => {
            const num = parseInt(val, 10);
            if (isNaN(num) || num <= 0) return 'Please enter a positive integer.';
          },
        });
        if (clack.isCancel(limitInput)) {
          continue;
        }
        const remoteArgs = await remoteQueryArgs();
        if (remoteArgs === null) continue;
        await handleHistory(['slow', '--limit', limitInput, '--interactive', ...remoteArgs], cwd);
      } else if (action === 'files') {
        const remoteArgs = await remoteQueryArgs();
        if (remoteArgs === null) continue;
        await handleHistory(['files', '--interactive', ...remoteArgs], cwd);
      } else if (action === 'tests') {
        const remoteArgs = await remoteQueryArgs();
        if (remoteArgs === null) continue;
        await handleHistory(['tests', '--interactive', ...remoteArgs], cwd);
      } else if (action === 'trends') {
        const trendType = await clack.select({
          message: `Select trend metric to visualize: ${pc.dim('(Esc to go back)')}`,
          options: [
            {
              value: 'passrate',
              label: '1. Pass Rate trend',
              hint: 'Visualize pass rate % across recent test runs',
            },
            {
              value: 'duration',
              label: '2. Duration trend',
              hint: 'Visualize execution duration across recent test runs',
            },
            { value: 'back', label: '← Back', hint: 'Return to history menu' },
          ],
        });

        if (clack.isCancel(trendType) || trendType === 'back') {
          continue;
        }

        const remoteArgs = await remoteQueryArgs();
        if (remoteArgs === null) continue;
        // Keep the trend metric positional first so extractPositionalArgs picks it up.
        await handleHistory(['trends', trendType, '--interactive', ...remoteArgs], cwd);
      } else if (action === 'report') {
        if (useLocal && !(await ensureLocalDbOrPromptMigrate(cwd, historyDir, 'Generate Report'))) {
          continue;
        }
        const remoteArgs = await remoteQueryArgs();
        if (remoteArgs === null) continue;
        const reportArgs = ['report', ...remoteArgs];
        const s = clack.spinner();
        s.start(
          useLocal
            ? 'Generating history report (history.json)...'
            : 'Generating history report from remote server (history.json)...'
        );
        await handleHistory(reportArgs, cwd);
        s.stop('History report generated successfully.');
      } else if (action === 'clean') {
        if (!(await ensureLocalDbOrPromptMigrate(cwd, historyDir, 'Clean History'))) continue;
        await interactiveCleanMenu(cwd);
      } else if (action === 'vacuum') {
        if (!(await ensureLocalDbOrPromptMigrate(cwd, historyDir, 'Vacuum Database'))) continue;
        const s = clack.spinner();
        s.start('Optimizing and repacking history.db (VACUUM)...');
        await handleHistory(['vacuum'], cwd);
        s.stop('Database optimization complete.');
      } else if (action === 'migrate') {
        const cleanChoice = await clack.confirm({
          message: `Delete source JSONL files after successful migration? ${pc.dim('(Esc to go back)')}`,
          initialValue: false,
        });
        if (clack.isCancel(cleanChoice)) {
          continue;
        }
        const migrateArgs = cleanChoice ? ['migrate', '--clean'] : ['migrate'];
        await handleHistory(migrateArgs, cwd);
      }
    } catch (err) {
      clack.log.error(err?.message || String(err));
    }

    console.log();
  }
}

/**
 * Main interactive CLI menu entrypoint.
 *
 * @param {string} cwd - Working directory.
 * @returns {Promise<void>}
 */
export async function runInteractiveMenu(cwd) {
  clack.intro(pc.cyan(pc.bold('Zen Reports CLI')));

  let running = true;

  while (running) {
    const selected = await clack.select({
      message: `What would you like to do? ${pc.dim('(Esc to exit)')}`,
      options: [
        { value: 'show', label: 'Show Report', hint: 'Serve and open the HTML report in browser' },
        {
          value: 'history',
          label: 'History',
          hint: 'Browse runs, flaky tests, regressions, trends & cleanup',
        },
        {
          value: 'summary',
          label: 'Summary',
          hint: 'View run overview, failed tests, project & file breakdowns',
        },
        { value: 'env', label: 'Environment', hint: 'Print OS, Node.js and test runner versions' },
        { value: 'help', label: 'Help', hint: 'Show CLI command usage and options' },
        { value: 'exit', label: 'Exit', hint: 'Quit Zen Reports CLI' },
      ],
    });

    if (clack.isCancel(selected) || selected === 'exit') {
      clack.outro(pc.dim('Goodbye!'));
      process.exit(0);
    }

    console.log();

    try {
      if (selected === 'show') {
        await handleShow(cwd);
        running = false;
        break;
      } else if (selected === 'history') {
        await interactiveHistoryMenu(cwd);
      } else if (selected === 'summary') {
        const summaryChoice = await clack.select({
          message: `Summary view: ${pc.dim('(Esc to go back)')}`,
          options: [
            {
              value: 'overview',
              label: 'Run Summary',
              hint: 'Overview, status counts, and failed tests for the current run',
            },
            {
              value: 'projects',
              label: 'Project Breakdown',
              hint: 'Per-project metrics for the current run',
            },
            {
              value: 'files',
              label: 'File Breakdown',
              hint: 'Per-spec-file metrics for the current run',
            },
            { value: 'back', label: '← Back', hint: 'Return to main menu' },
          ],
        });

        if (clack.isCancel(summaryChoice) || summaryChoice === 'back') {
          continue;
        }

        await handleSummary(
          cwd,
          summaryChoice === 'overview' ? ['--interactive'] : [`--${summaryChoice}`, '--interactive']
        );
      } else if (selected === 'env') {
        await handleEnv(cwd);
      } else if (selected === 'help') {
        printHelp();
      }
    } catch (err) {
      clack.log.error(err?.message || String(err));
    }

    console.log();
  }

  clack.outro(pc.dim('Done.'));
}
