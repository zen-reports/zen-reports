import { existsSync } from 'fs';
import { resolve } from 'path';
import * as clack from '@clack/prompts';
import pc from 'picocolors';
import { getReportOutputDir, resolveRemoteHistoryConfig } from './common.js';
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
 * Prompts the user to pick a project to scope a remote history query, listing
 * projects from the remote server so the picker mirrors the dashboard selector.
 *
 * @param {string} cwd - Working directory.
 * @param {string} historyDir - Report output directory name used to resolve the remote config.
 * @returns {Promise<string | null>} Selected project ID ('' for all projects), or null when the user cancels.
 */
async function promptRemoteProject(cwd, historyDir) {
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

  if (projects.length === 0) return '';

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
  return choice;
}

/**
 * Handles the interactive History submenu.
 *
 * @param {string} cwd - Working directory.
 * @returns {Promise<void>}
 */
async function interactiveHistoryMenu(cwd) {
  const historyDir = getReportOutputDir();
  const hasRemote = Boolean(resolveRemoteHistoryConfig(cwd, historyDir));
  const hasLocal = existsSync(resolve(cwd, historyDir, 'history.db'));
  let useLocal = true;

  while (true) {
    const sourceLabel = useLocal ? 'Local' : 'Remote';
    // Remote source only serves runs & report; analytics stay on local history.
    const localOnly = useLocal ? '' : pc.dim(' — local source only');
    const action = await clack.select({
      message: `History Options (${pc.cyan(`Source: ${sourceLabel}`)}${useLocal ? '' : pc.dim(' — runs & report only')}): ${pc.dim('(Esc to go back)')}`,
      options: [
        ...(hasRemote && hasLocal
          ? [
              {
                value: 'toggle-source',
                label: 'Switch Source',
                hint: useLocal
                  ? 'Currently Local — switch to Remote (remote serves runs & report)'
                  : 'Currently Remote — switch to Local',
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
          hint: `Tests that passed in some runs and failed in others${localOnly}`,
        },
        {
          value: 'regressions',
          label: 'Regressions',
          hint: `Tests that passed previously and failed in latest${localOnly}`,
        },
        {
          value: 'slow',
          label: 'Slow Tests',
          hint: `Top slowest test executions across runs${localOnly}`,
        },
        {
          value: 'files',
          label: 'Spec Files',
          hint: `Cross-run metrics grouped by spec file${localOnly}`,
        },
        { value: 'tests', label: 'Tests', hint: `Cross-run metrics per test case${localOnly}` },
        {
          value: 'trends',
          label: 'Trends',
          hint: `Pass rate and duration trends over time${localOnly}`,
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
        if (useLocal) {
          await handleHistory(['runs', '--interactive'], cwd);
        } else {
          const projectId = await promptRemoteProject(cwd, historyDir);
          if (projectId === null) continue;
          await handleHistory(
            ['runs', '--interactive', '--remote', ...(projectId ? ['--project', projectId] : [])],
            cwd
          );
        }
      } else if (action === 'upload') {
        await handleHistory(['upload'], cwd);
      } else if (action === 'flaky') {
        await handleHistory(['flaky', '--interactive'], cwd);
      } else if (action === 'regressions') {
        await handleHistory(['regressions', '--interactive'], cwd);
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
        await handleHistory(['slow', '--limit', limitInput, '--interactive'], cwd);
      } else if (action === 'files') {
        await handleHistory(['files', '--interactive'], cwd);
      } else if (action === 'tests') {
        await handleHistory(['tests', '--interactive'], cwd);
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

        await handleHistory(['trends', trendType, '--interactive'], cwd);
      } else if (action === 'report') {
        let reportArgs = ['report'];
        if (!useLocal) {
          const projectId = await promptRemoteProject(cwd, historyDir);
          if (projectId === null) continue;
          reportArgs = ['report', '--remote', ...(projectId ? ['--project', projectId] : [])];
        }
        const s = clack.spinner();
        s.start(
          useLocal
            ? 'Generating history report (history.json)...'
            : 'Generating history report from remote server (history.json)...'
        );
        await handleHistory(reportArgs, cwd);
        s.stop('History report generated successfully.');
      } else if (action === 'clean') {
        await interactiveCleanMenu(cwd);
      } else if (action === 'vacuum') {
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
          hint: 'Output markdown summary snippet for latest run',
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
              value: 'markdown',
              label: 'Markdown Summary',
              hint: 'CI-ready snippet of the current run',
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

        await handleSummary(cwd, summaryChoice === 'markdown' ? [] : [summaryChoice]);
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
