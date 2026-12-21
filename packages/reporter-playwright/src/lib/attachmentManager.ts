import {
  processAttachments as processSharedAttachments,
  type RawAttachment,
} from '@zen-reports/zen-runtime';
import type { TestCase as TestCaseModel } from '@zen-reports/zen-core';

/**
 * Raw Playwright attachment shape. The reporter type declares `body?: Buffer`,
 * but `test.attach` also accepts plain strings, which Playwright treats as
 * raw utf-8 text.
 */
export type PlaywrightRawAttachment = {
  name: string;
  path?: string;
  body?: Buffer | string;
  contentType?: string;
};

/**
 * Adapts Playwright test result attachments to the shared attachment manager.
 *
 * Playwright delivers string bodies as raw utf-8 text, whereas the shared
 * manager assumes string bodies are base64-encoded unless declared otherwise.
 *
 * @param testId - Playwright test ID.
 * @param rawAttachments - Raw Playwright attachments from the test result.
 * @param outputDirName - Relative or absolute output directory name.
 * @returns Formatted list of attachments, or undefined if empty.
 */
export function processAttachments(
  testId: string,
  rawAttachments: PlaywrightRawAttachment[],
  outputDirName: string
): TestCaseModel['attachments'] {
  const raw: RawAttachment[] = rawAttachments.map((att) => ({
    name: att.name,
    contentType: att.contentType,
    path: att.path,
    body: att.body,
    ...(att.body != null && typeof att.body === 'string' ? { bodyEncoding: 'utf-8' as const } : {}),
  }));
  return processSharedAttachments(testId, raw, outputDirName);
}
