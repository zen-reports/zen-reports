import { useState, useMemo, useCallback } from 'react';
import type { Attachment, TestCase, TestStep } from '@zen-reports/zen-core/browser';
import { extractVisualDiffPairs } from '@zen-reports/zen-core/browser';
import SearchInput from './SearchInput';
import { VisualDiffViewer } from '../visual-regression/VisualDiffViewer';
import { buildAttempts, collectAttemptAttachments } from './test-case-detail/AttemptView';
import { AttemptTabSelector } from './test-case-detail/AttemptTabSelector';
import { StepItem } from './test-case-detail/StepItem';
import { TestAttachments } from './test-case-detail/TestAttachments';
import { TestErrorAlert } from './test-case-detail/TestErrorAlert';
import { TestStdOutput } from './test-case-detail/TestStdOutput';
import {
  UniversalPreviewModal,
  buildAttemptPreviewItems,
} from './test-case-detail/UniversalPreviewModal';

export interface TestCaseDetailProps {
  testCase: TestCase;
  showSteps?: boolean;
}

/**
 * Detailed view of a test case attempt including annotations, steps, attachments, errors, and output.
 *
 * @param props - Component properties.
 * @param props.testCase - The test case object containing attempts and metadata.
 * @param [props.showSteps=true] - Whether to render the execution steps section.
 * @returns The rendered test case detail component.
 */
export default function TestCaseDetail({ testCase, showSteps = true }: TestCaseDetailProps) {
  const attempts = useMemo(() => buildAttempts(testCase), [testCase]);
  const [activeAttemptIdx, setActiveAttemptIdx] = useState(attempts.length - 1);
  const activeAttempt = attempts[Math.max(0, Math.min(activeAttemptIdx, attempts.length - 1))];
  const [previewModalIndex, setPreviewModalIndex] = useState<number | null>(null);
  const [stepSearchTerm, setStepSearchTerm] = useState('');

  const validAnnotations = useMemo(() => {
    const caseAnnotations = testCase.annotations || [];
    return caseAnnotations.filter((anno) => anno.description && anno.description.trim().length > 0);
  }, [testCase.annotations]);

  const getAttachmentUrl = useCallback((att: Attachment): string | null => {
    if (att.body) {
      if (att.body.startsWith('data:')) {
        return att.body;
      }
      const mime = att.contentType || 'image/png';
      return `data:${mime};base64,${att.body}`;
    }
    if (att.path) {
      if (typeof window !== 'undefined') {
        try {
          return new URL(att.path, window.location.href).href;
        } catch {
          return att.path;
        }
      }
      return att.path;
    }
    return null;
  }, []);

  const attachments = useMemo(() => collectAttemptAttachments(activeAttempt), [activeAttempt]);

  const visualDiffPairs = useMemo(
    () => extractVisualDiffPairs(attachments, getAttachmentUrl),
    [attachments, getAttachmentUrl]
  );

  const previewItems = useMemo(
    () => buildAttemptPreviewItems(activeAttempt, attachments, getAttachmentUrl),
    [activeAttempt, attachments, getAttachmentUrl]
  );

  const filteredSteps = useMemo(() => {
    if (!activeAttempt.steps) return [];
    const query = stepSearchTerm.trim().toLowerCase();
    if (!query) return activeAttempt.steps;

    const matchesStep = (step: TestStep): boolean => {
      if (step.title && step.title.toLowerCase().includes(query)) {
        return true;
      }
      if (step.params && Object.keys(step.params).length > 0) {
        const paramsText = Object.values(step.params)
          .map((val) => (typeof val === 'object' ? JSON.stringify(val) : String(val)))
          .join(', ')
          .toLowerCase();
        if (paramsText.includes(query)) {
          return true;
        }
      }
      if (step.subSteps && step.subSteps.length > 0) {
        return step.subSteps.some(matchesStep);
      }
      return false;
    };

    return activeAttempt.steps.filter(matchesStep);
  }, [activeAttempt.steps, stepSearchTerm]);

  const hasNoDetails =
    !activeAttempt.steps &&
    !activeAttempt.error &&
    attachments.length === 0 &&
    (!activeAttempt.stdout || activeAttempt.stdout.length === 0) &&
    (!activeAttempt.stderr || activeAttempt.stderr.length === 0);

  return (
    <>
      {/* Test Case Annotations & Description */}
      {validAnnotations.length > 0 && (
        <div className="mb-4">
          <h5 className="mb-2 text-xs font-bold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
            Annotations & Description
          </h5>
          <div className="space-y-2">
            {validAnnotations.map((anno) => (
              <div
                key={`valid-anno-${anno.type}-${anno.description}`}
                className="rounded-md border border-border-default bg-canvas p-3 text-sm shadow-xs"
              >
                <div className="mb-1 flex items-center gap-2">
                  <span className="inline-flex items-center rounded bg-surface-200 px-2 py-0.5 text-xs font-semibold text-text-body-mid dark:bg-surface-200/50">
                    {anno.type}
                  </span>
                </div>
                <p className="text-sm font-medium text-text-ink dark:text-text-on-primary">
                  {anno.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Attempt Retry Selector Tabs */}
      <AttemptTabSelector
        attempts={attempts}
        activeAttemptIdx={activeAttemptIdx}
        onSelectAttempt={setActiveAttemptIdx}
      />

      {/* Execution Steps Filter & Steps */}
      {showSteps && activeAttempt.steps && activeAttempt.steps.length > 0 && (
        <div className="mb-4">
          <div className="mb-2 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <h5 className="text-xs font-bold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
              Execution Steps
            </h5>
            <SearchInput
              value={stepSearchTerm}
              onChange={setStepSearchTerm}
              placeholder="Filter steps by title or arguments..."
              className="w-full sm:w-64"
            />
          </div>
          {filteredSteps.length > 0 ? (
            <div className="space-y-2">
              {filteredSteps.map((step, idx) => (
                <StepItem
                  key={`step-${step.title}-${step.duration}-${step.location?.line || ''}`}
                  step={step}
                  idx={idx}
                />
              ))}
            </div>
          ) : (
            <p className="py-2 text-xs text-text-body-mid italic dark:text-text-muted">
              No execution steps match "{stepSearchTerm}".
            </p>
          )}
        </div>
      )}

      {/* Attachments */}
      <TestAttachments
        attachments={attachments}
        getAttachmentUrl={getAttachmentUrl}
        previewItems={previewItems}
        onOpenPreview={(idx) => setPreviewModalIndex(idx)}
      />

      {/* Direct Errors */}
      {activeAttempt.error && (
        <TestErrorAlert error={activeAttempt.error} status={activeAttempt.status} />
      )}

      {/* Visual Regression Diff Section */}
      {visualDiffPairs.length > 0 && (
        <div className="mb-4 space-y-3">
          <h5 className="text-xs font-bold tracking-wider text-text-body-mid uppercase dark:text-text-muted">
            Visual Regression Comparison
          </h5>
          {visualDiffPairs.map((pair) => (
            <VisualDiffViewer key={pair.name || pair.actualUrl || pair.expectedUrl} pair={pair} />
          ))}
        </div>
      )}

      {/* Standard Output (stdout & stderr) */}
      <TestStdOutput
        stdout={activeAttempt.stdout}
        stderr={activeAttempt.stderr}
        previewItems={previewItems}
        onOpenPreview={(idx) => setPreviewModalIndex(idx)}
      />

      {/* Unified Preview Modal */}
      {previewModalIndex !== null && (
        <UniversalPreviewModal
          isOpen={previewModalIndex !== null}
          onClose={() => setPreviewModalIndex(null)}
          items={previewItems}
          initialIndex={previewModalIndex}
        />
      )}

      {/* No Details Fallback */}
      {hasNoDetails && (
        <p className="text-sm text-text-body-mid italic dark:text-text-muted">
          {attempts.length > 1
            ? 'No detailed steps or errors recorded for this attempt.'
            : 'No detailed steps or errors recorded.'}
        </p>
      )}
    </>
  );
}
