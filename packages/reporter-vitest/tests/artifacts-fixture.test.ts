/**
 * Real artifact fixture for the Zen Vitest reporter.
 *
 * Unlike the mock-driven tests in `attachments.test.ts`, this test runs under
 * real Vitest and records an actual artifact via `recordArtifact` (Vitest
 * 4.0.11+ experimental artifacts API). When the unit project runs with
 * `ZenVitestReporter` (see `vitest.config.ts`), the attached screenshot is
 * copied into `<outputDir>/attachments/`, embedded in `report.json`, and is
 * viewable in the generated HTML report: open the test detail view to see
 * the attachment preview and download.
 */
import { existsSync, readFileSync } from 'fs';
import * as path from 'path';
import { expect, it, recordArtifact } from 'vitest';

it('records an artifact visible in the report', { tags: ['attachment'] }, async (context) => {
  const fixturePath = path.join(import.meta.dirname, 'fixtures', 'sample-screenshot.png');
  expect(existsSync(fixturePath)).toBe(true);
  expect(readFileSync(fixturePath).length).toBeGreaterThan(0);

  await recordArtifact(context.task, {
    type: 'attachment:screenshot',
    attachments: [{ contentType: 'image/png', path: fixturePath }],
  });
});
