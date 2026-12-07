import { expect, test } from './coverage-fixture';

/**
 * Run ID of the older fixture run persisted in
 * `e2e/fixtures/fixture-report-server/history.db`. The ID is deterministic
 * (`buildRunId` = start timestamp + slugified run name), so it is stable
 * across fixture regenerations.
 */
const OLDER_RUN_ID = '2025-01-01T09-00-00-000Z__ui-e2e-older-run';

test.describe('Zen Reports dashboard (server mode)', () => {
  test('renders the run history table and switches runs from it', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    await page.locator('aside nav button', { hasText: 'History' }).click();

    // Real history data replaces the offline-mode notice.
    await expect(page.getByText('Execution Runs History')).toBeVisible();
    await expect(page.getByText('History and cross-run insights require server mode')).toHaveCount(
      0
    );

    // Both fixture runs appear in the table, newest first.
    await expect(page.getByRole('row', { name: /UI E2E Fixture Run/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /UI E2E Older Run/ })).toBeVisible();

    // The per-row button loads that run's report from /api/runs.
    await page.getByRole('button', { name: 'Switch to UI E2E Older Run' }).click();
    await expect(page).toHaveURL(`/?runId=${OLDER_RUN_ID}`);

    // The overview now reflects the older run's results (2 passed,
    // 1 failed, 0 skipped instead of 1/1/1).
    await page.locator('aside nav button', { hasText: 'Overview' }).click();
    await expect(page.getByText('UI E2E Older Run', { exact: true })).toBeVisible();
    await expect(page.getByTestId('status-value-passed')).toHaveText('2');
    await expect(page.getByTestId('status-value-failed')).toHaveText('1');
    await expect(page.getByTestId('status-value-skipped')).toHaveText('0');
  });

  test('switches runs via the header quick switcher', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    await expect(page.getByRole('button', { name: 'Switch Run' })).toBeVisible();
    await page.getByRole('button', { name: 'Switch Run' }).click();
    const menu = page.getByRole('menu', { name: 'Test run quick switcher' });
    await expect(menu.getByText('Recent Executions')).toBeVisible();

    // The latest run row carries both the Latest and Viewing badges.
    await expect(menu.getByText('Latest')).toBeVisible();
    await expect(menu.getByText('Viewing')).toHaveCount(1);
    await expect(menu.getByText('UI E2E Fixture Run')).toBeVisible();
    await expect(menu.getByText('UI E2E Older Run')).toBeVisible();

    // Selecting the older run deep-links and reloads the report.
    await menu.getByRole('menuitem', { name: /UI E2E Older Run/ }).click();
    await expect(page).toHaveURL(`/?runId=${OLDER_RUN_ID}`);
    await expect(page.getByText('Execution Run Switched')).toBeVisible();
    await expect(page.getByTestId('status-value-passed')).toHaveText('2');
    await expect(page.getByTestId('status-value-failed')).toHaveText('1');
  });

  test('deep-links to a historical run on first paint', async ({ page }) => {
    await page.goto(`/?runId=${OLDER_RUN_ID}`);
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    // The older run's report loads straight from /api/runs with no interaction.
    await expect(page.getByText('UI E2E Older Run', { exact: true })).toBeVisible();
    await expect(page.getByTestId('status-value-passed')).toHaveText('2');
    await expect(page.getByTestId('status-value-skipped')).toHaveText('0');

    // The quick switcher marks the deep-linked run as the one being viewed.
    await page.getByRole('button', { name: 'Switch Run' }).click();
    const menu = page.getByRole('menu', { name: 'Test run quick switcher' });
    await expect(menu.getByText('Viewing')).toHaveCount(1);
    await expect(menu.getByText('Jump to Latest Run')).toBeVisible();
  });

  test('shows the not-found state for an unknown run and recovers', async ({ page }) => {
    await page.goto('/?runId=does-not-exist');
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    await expect(page.getByText('Test Run Not Found')).toBeVisible();
    await expect(page.locator('code', { hasText: 'does-not-exist' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose From History' })).toBeVisible();

    // Recovery reloads report.json and clears the runId query param.
    await page.getByRole('button', { name: 'Return to Latest Run' }).click();
    await expect(page).toHaveURL(/^[^?]*$/);
    await expect(page.getByText('Switched to Latest Execution Run')).toBeVisible();
    await expect(page.getByText('UI E2E Fixture Run', { exact: true })).toBeVisible();
  });

  test('selects runs from the quick switcher with keyboard shortcuts', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    // Wait for the switcher to be ready before using the Q shortcut.
    await expect(page.getByRole('button', { name: 'Switch Run' })).toBeVisible();
    // Q opens the quick switcher. Under parallel load the first keydown can
    // land before the app's window keydown wiring settles, so retry briefly.
    const menu = page.getByRole('menu', { name: 'Test run quick switcher' });
    for (let attempt = 0; attempt < 5; attempt++) {
      await page.keyboard.press('q');
      if ((await menu.count()) > 0) break;
      await page.waitForTimeout(100);
    }
    await expect(menu.getByText('Recent Executions')).toBeVisible();

    // Pressing 1 switches to the first selectable (older) run.
    await page.keyboard.press('1');
    await expect(page).toHaveURL(`/?runId=${OLDER_RUN_ID}`);
    await expect(page.getByText('UI E2E Older Run', { exact: true })).toBeVisible();

    // Reopening the switcher offers the L shortcut to jump back to latest.
    await page.keyboard.press('q');
    await expect(menu.getByText('Jump to Latest Run')).toBeVisible();

    await page.keyboard.press('l');
    await expect(page).toHaveURL(/^[^?]*$/);
    await expect(page.getByText('Switched to Latest Execution Run')).toBeVisible();
  });

  test('opens the full run switcher modal with the / shortcut', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    await expect(page.getByRole('button', { name: 'Switch Run' })).toBeVisible();
    await page.keyboard.press('/');
    // BaseModal renders its panel inside a fixed full-screen overlay.
    const modal = page.locator('div.fixed.inset-0');
    await expect(modal.getByText('Switch Execution Run')).toBeVisible();
    await expect(modal.getByText('UI E2E Fixture Run', { exact: true })).toBeVisible();
    await expect(modal.getByText('UI E2E Older Run', { exact: true })).toBeVisible();

    // Escape closes the modal via BaseModal.
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  });

  test('renders Insights tab with slowest tests and guide modal in server mode', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    await page.locator('aside nav button', { hasText: 'Insights' }).click();

    // Real insights data replaces the offline-mode notice.
    await expect(
      page.getByText('Flaky, regression, and slowest test analytics require server mode')
    ).toHaveCount(0);

    await expect(page.getByRole('heading', { name: 'Flaky Tests' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Regressions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Slowest Tests' })).toBeVisible();

    // Slowest tests table renders rows from history.json.
    await expect(page.getByRole('cell', { name: 'fails with assertion error' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'passes correctly' })).toBeVisible();
  });
});
