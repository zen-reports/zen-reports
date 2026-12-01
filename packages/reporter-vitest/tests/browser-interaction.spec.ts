/**
 * Browser-interaction fixture for the Zen Vitest reporter.
 *
 * Only runs under `vitest.browser.config.ts`. Vitest browser mode executes
 * each test file inside a *persistent tester iframe*, and the browser
 * orchestrator forbids navigating that document to an external origin —
 * `location.assign(...)` to an external URL kills the iframe connection
 * ("Cannot connect to the iframe. Did you change the location …?"). The
 * orchestrator source explicitly warns: "Make sure that your test code does
 * not change window's location … consider using memory-based routing for
 * tests."
 *
 * Because Playwright-style `page.goto('external-site')` navigation is
 * therefore impossible, this fixture exercises what browser mode *can* do
 * against the same external site (`zen-reporter.vercel.app`) used by the
 * Playwright fixtures:
 *
 * 1. Real external-site reachability from the browser: a cross-origin
 *    `fetch` of the live page (the site serves `Access-Control-Allow-Origin:
 *    *`) with content assertions on the returned HTML.
 * 2. `userEvent.click` / `userEvent.fill` interaction, driven against a
 *    local DOM that mirrors the site's interactive elements (the
 *    "Getting Started" link and the search dialog input), which is the
 *    memory-based-routing pattern the orchestrator prescribes.
 */
import { userEvent, page } from 'vitest/browser';
import { expect, it } from 'vitest';

const SITE = 'https://zen-reporter.vercel.app';

/**
 * Clears the document body so each test starts from a clean DOM.
 *
 * @returns {void}
 */
function resetDocument(): void {
  document.body.innerHTML = '';
}

it('reaches the external site from the browser via cross-origin fetch', async () => {
  const response = await fetch(SITE);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('Getting Started');
  expect(html.toLowerCase()).toContain('search');
});

it('clicks the Getting Started link via userEvent', async () => {
  resetDocument();
  const nav = document.createElement('nav');
  const link = document.createElement('a');
  link.textContent = 'Getting Started';
  // Memory-based "navigation": the click handler records the destination
  // instead of loading a new document, which is what the orchestrator allows.
  let destination: string | null = null;
  link.addEventListener('click', (event) => {
    event.preventDefault();
    destination = (event.currentTarget as HTMLElement).getAttribute('href');
  });
  link.setAttribute('href', '#installation');
  nav.appendChild(link);
  document.body.appendChild(nav);

  await userEvent.click(page.getByText('Getting Started'));
  expect(destination).toBe('#installation');
});

it('types into the search input via userEvent', async () => {
  resetDocument();
  const input = document.createElement('input');
  input.setAttribute('type', 'search');
  input.setAttribute('aria-label', 'Search');
  document.body.appendChild(input);

  await userEvent.fill(page.getByRole('searchbox'), 'zr history');
  expect(input.value).toBe('zr history');
});
