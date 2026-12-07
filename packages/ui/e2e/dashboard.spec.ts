import { expect, test } from '@playwright/test';

/**
 * End-to-end tests for the Zen Reports dashboard, run against the committed
 * fixture report in `e2e/fixtures/fixture-report/report.json` (served by the vite
 * dev server started by `playwright.config.ts`).
 */
test.describe('Zen Reports dashboard', () => {
  test('renders the overview from the fixture report', async ({ page }) => {
    await page.goto('/');

    // The fixture run uses the Playwright runner, so the document title reflects it.
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    // Header shows the fixture project and run names.
    await expect(page.getByText('ui-e2e')).toBeVisible();
    await expect(page.getByText('UI E2E Fixture Run')).toBeVisible();

    // Sidebar shows all full-report tabs.
    for (const tab of [
      'Overview',
      'Projects',
      'Suites',
      'Files',
      'Failures',
      'History',
      'Insights',
      'Trends',
    ]) {
      await expect(page.locator('aside nav button', { hasText: tab })).toBeVisible();
    }
  });

  test('shows the fixture failure on the Failures tab', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    await page.locator('aside nav button', { hasText: 'Failures' }).click();

    // Failure group header (spec file) is visible while the group is collapsed.
    await expect(page.getByText('demo.spec.ts')).toBeVisible();

    // Expanding the group reveals the failed case card.
    await page.getByRole('button', { name: 'Expand All' }).click();
    await expect(page.getByText('fails with assertion error')).toBeVisible();

    // Expanding the case card reveals the error message.
    await page.getByRole('button', { name: 'Show details' }).click();
    await expect(page.getByText('Expected 1 but received 2')).toBeVisible();
  });

  test('switches tabs via sidebar navigation', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Zen Reports — Playwright Test Results');

    await page.locator('aside nav button', { hasText: 'Suites' }).click();
    await expect(page.getByText('Demo Suite')).toBeVisible();

    await page.locator('aside nav button', { hasText: 'Files' }).click();
    await expect(page.getByText('demo.spec.ts').first()).toBeVisible();
  });

  test('renders overview stats from the fixture summary', async ({ page }) => {
    await page.goto('/');

    // Metadata strip: run duration, worker count, and total test count.
    await expect(page.getByText('Test Run Info')).toBeVisible();

    const runInfo = page.getByTestId('test-run-info');
    await expect(runInfo.getByText('5s', { exact: true })).toBeVisible();
    await expect(runInfo.getByText('1 Worker', { exact: true })).toBeVisible();

    // Status breakdown cards: Passed / Flaky / Failed / Timed Out / Interrupted / Skipped.
    // Values are asserted via stable test ids so styling changes cannot break them.
    await expect(page.getByTestId('status-value-passed')).toHaveText('1');
    await expect(page.getByTestId('status-value-flaky')).toHaveText('0');
    await expect(page.getByTestId('status-value-failed')).toHaveText('1');
    await expect(page.getByTestId('status-value-timed-out')).toHaveText('0');
    await expect(page.getByTestId('status-value-interrupted')).toHaveText('0');
    await expect(page.getByTestId('status-value-skipped')).toHaveText('1');
  });

  test('toggles dark mode from the header controls', async ({ page }) => {
    await page.goto('/');

    // Default mode is system with Playwright's default light color scheme,
    // so <html> carries no `dark` class initially.
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    await page.getByRole('button', { name: 'Dark Mode' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.getByRole('button', { name: 'Light Mode' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('filters files via the search bar', async ({ page }) => {
    await page.goto('/');
    await page.locator('aside nav button', { hasText: 'Files' }).click();

    const search = page.locator('input[data-search-input]');
    await expect(search).toBeVisible();

    // A non-matching term hides the single fixture file.
    await search.fill('no-such-file');
    await expect(page.getByText('No matching files found')).toBeVisible();

    // Clearing the search restores the file.
    await search.fill('');
    await expect(page.getByText('demo.spec.ts').first()).toBeVisible();
  });

  test('collapses the sidebar to icon-only mode', async ({ page }) => {
    await page.goto('/');

    await page.getByTestId('sidebar-collapse').click();

    // Tab labels are hidden in collapsed mode; only the expand control remains.
    await expect(page.getByRole('button', { name: 'Expand sidebar (\\)' })).toBeVisible();
    await expect(page.locator('aside nav button', { hasText: 'Overview' })).toHaveCount(0);
  });

  test('shows offline notices on History and Insights tabs', async ({ page }) => {
    await page.goto('/');

    await page.locator('aside nav button', { hasText: 'History' }).click();
    await expect(
      page.getByText('History and cross-run insights require server mode')
    ).toBeVisible();

    await page.locator('aside nav button', { hasText: 'Insights' }).click();
    await expect(
      page.getByText('Flaky, regression, and slowest test analytics require server mode')
    ).toBeVisible();
  });
});
