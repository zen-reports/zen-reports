import { expect, expectDashboardTitle, test } from './coverage-fixture';

/**
 * End-to-end tests for the Zen Reports dashboard, run against the committed
 * fixture report in `e2e/fixtures/fixture-report/report.json` (served by the vite
 * dev server started by `playwright.config.ts`).
 */
test.describe('Zen Reports dashboard', () => {
  test('renders the overview from the fixture report', async ({ page }) => {
    await page.goto('/');

    await expectDashboardTitle(page);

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
    await expectDashboardTitle(page);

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
    await expectDashboardTitle(page);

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

    // Header execution-environment pill and the test environment in the strip.
    await expect(page.getByTestId('execution-environment')).toHaveText('Run on CI');
    await expect(runInfo.getByText(/^Test Environment:$/)).toBeVisible();
    await expect(runInfo.getByText('staging', { exact: true })).toBeVisible();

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

  test('starts collapsed at exactly 1023px viewport width', async ({ page }) => {
    // Just below the lg breakpoint threshold
    await page.setViewportSize({ width: 1023, height: 768 });
    await page.goto('/');

    // Sidebar should start collapsed at 1023px (one pixel below threshold)
    await expect(page.getByRole('button', { name: 'Expand sidebar (\\)' })).toBeVisible();
    await expect(page.locator('aside nav button', { hasText: 'Overview' })).toHaveCount(0);
  });

  test('starts expanded at exactly 1024px viewport width', async ({ page }) => {
    // At the lg breakpoint threshold
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');

    // Sidebar should start expanded at 1024px (the lg breakpoint)
    await expect(page.getByRole('button', { name: 'Collapse' })).toBeVisible();
    await expect(page.locator('aside nav button', { hasText: 'Overview' })).toBeVisible();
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

  test('shows failure details with stdout, stderr, and code snippet', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    await page.locator('aside nav button', { hasText: 'Failures' }).click();
    await page.getByRole('button', { name: 'Expand All' }).click();
    await page.getByRole('button', { name: 'Show details' }).click();

    // Direct error block: error name, stack trace, and code snippet.
    await expect(page.getByText('AssertionError', { exact: true })).toBeVisible();
    await expect(page.getByText('Stack Trace:')).toBeVisible();
    await expect(page.locator('pre', { hasText: 'at demo.spec.ts:10:5' })).toBeVisible();
    // The assertion snippet renders in its own monospace block; the text is
    // unique on the page, so assert by exact text rather than utility classes.
    await expect(page.getByText('expect(received).toBe(1);', { exact: true })).toBeVisible();

    // Standard output and error sections render the fixture log lines.
    await expect(page.getByText('Standard Output (stdout)')).toBeVisible();
    await expect(page.locator('pre', { hasText: 'step one finished' })).toBeVisible();
    await expect(page.getByText('Standard Error (stderr)')).toBeVisible();
    await expect(page.locator('pre', { hasText: 'warning: flaky network' })).toBeVisible();
  });

  test('shows the notification banner and center, and marks all read', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    // The fixture config warning surfaces as an alert banner in the summary view.
    await page.goto('/?view=summary');
    await expect(page.getByText('Configuration Notice:', { exact: true })).toBeVisible();
    await expect(
      page.getByText('report generated with history tracking disabled (standalone mode)')
    ).toBeVisible();

    // The full dashboard shows an unread badge on the sidebar notification button.
    await page.goto('/');
    // The sidebar notification button shows an unread badge.
    await expect(page.getByLabel('1 unread notification')).toBeVisible();

    // Opening the notification center lists the warning.
    await page.locator('aside button', { hasText: 'Notifications' }).click();
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
    await expect(
      page.getByText('report generated with history tracking disabled (standalone mode)')
    ).toBeVisible();

    // Marking everything read clears the unread state in the modal and sidebar.
    await page.getByRole('button', { name: 'Mark All Read' }).click();
    await expect(page.getByRole('button', { name: 'Mark All Read' })).toHaveCount(0);
    await expect(page.getByLabel('1 notifications, all read')).toBeVisible();

    // Closing the modal leaves the muted read badge on the sidebar button.
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('1 read notification')).toBeVisible();
  });

  test('navigates tabs and toggles the sidebar with keyboard shortcuts', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    // Number keys jump to tabs by sidebar position (3 = Suites, 5 = Failures).
    await page.keyboard.press('3');
    await expect(page.getByText('Demo Suite')).toBeVisible();

    await page.keyboard.press('5');
    await expect(page.getByText('demo.spec.ts')).toBeVisible();

    // The backslash key collapses the sidebar to icon-only mode and restores it.
    await page.keyboard.press('\\');
    await expect(page.getByRole('button', { name: 'Expand sidebar (\\)' })).toBeVisible();
    await expect(page.locator('aside nav button', { hasText: 'Overview' })).toHaveCount(0);

    await page.keyboard.press('\\');
    await expect(page.locator('aside nav button', { hasText: 'Overview' })).toBeVisible();
  });

  test('focuses the active tab search input with the F shortcut', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    await page.locator('aside nav button', { hasText: 'Files' }).click();
    const search = page.locator('input[data-search-input]');
    await expect(search).toBeVisible();

    await page.keyboard.press('f');
    await expect(search).toBeFocused();
  });

  test('expands all failure groups with the X shortcut', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    await page.locator('aside nav button', { hasText: 'Failures' }).click();

    await page.keyboard.press('x');
    await expect(page.getByText('fails with assertion error')).toBeVisible();
  });

  test('opens the notification center with the O shortcut', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    await page.keyboard.press('o');
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
  });

  test('persists dark mode and theme palette across reloads', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    // The theme palette defaults to Bamboo when no preference is stored.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'bamboo');

    // The header Dark Mode button persists its choice to localStorage.
    await page.getByRole('button', { name: 'Dark Mode' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    // The T key cycles the palette: Bamboo -> Lotus -> Oasis.
    await page.keyboard.press('t');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'lotus');
    await page.keyboard.press('t');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'oasis');

    // Both preferences survive a full page reload.
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'oasis');
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem('zen-theme'))).toBe('oasis');
    expect(await page.evaluate(() => localStorage.getItem('zen-dark-mode'))).toBe('dark');
  });

  test('filters suites by status to show only failed cases', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    await page.locator('aside nav button', { hasText: 'Suites' }).click();

    // The Status multi-select opens with every available status preselected.
    await page.getByRole('button', { name: /Status/ }).click();
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.getByRole('button', { name: 'failed' }).click();
    await page.getByRole('button', { name: 'Apply' }).click();

    // The suite summary now counts only the failing case.
    await expect(page.getByText('1 failed')).toBeVisible();
    await expect(page.getByText('1 tests')).toBeVisible();

    // Expanding the suite reveals only the failing case card.
    await page.locator('summary', { hasText: 'Demo Suite' }).click();
    await expect(page.getByText('fails with assertion error')).toBeVisible();
    await expect(page.getByText('passes correctly')).toHaveCount(0);
    await expect(page.getByText('is skipped by tag')).toHaveCount(0);
  });

  test('previews image and text attachments from test failure details', async ({ page }) => {
    await page.goto('/');
    await expectDashboardTitle(page);

    await page.locator('aside nav button', { hasText: 'Suites' }).click();
    await page.locator('summary', { hasText: 'Demo Suite' }).click();
    await page.getByText('fails with assertion error').click();

    await expect(page.getByRole('heading', { name: 'Attachments' })).toBeVisible();
    await expect(page.getByText('failure-screenshot.png')).toBeVisible();
    await expect(page.getByText('debug.log')).toBeVisible();

    // Open image attachment preview modal.
    await page.getByText('failure-screenshot.png').click();
    const modal = page.locator('div.fixed.inset-0');
    await expect(modal.locator('img[alt="failure-screenshot.png"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);

    // Open text attachment preview modal.
    await page.getByText('debug.log').click();
    await expect(modal.getByText('debug line 1')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);

    // Open missing image attachment preview modal and verify fallback state.
    await page.getByText('missing-screenshot.png').click();
    await expect(modal.getByText('Attachment file could not be loaded')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  });
});
