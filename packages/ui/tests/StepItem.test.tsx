import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestStep } from '@zen-reports/zen-core';

import { StepItem } from '../src/components/shared/test-case-detail/StepItem';

const failedStep: TestStep = {
  title: 'Click Submit',
  duration: 320,
  status: 'failed',
  annotations: [],
  attachments: [],
  params: { selector: '#submit' },
  snippet: 'await page.click("#submit")',
  error: {
    name: 'Error',
    message: 'Element is not visible',
    stack: 'Error: Element is not visible',
    location: { file: 'form.spec.ts', line: 12, column: 5 },
    snippet: '',
    cause: null,
  },
};

describe('StepItem', () => {
  it('renders step title, index, and expands to show snippet and error', () => {
    render(<StepItem step={failedStep} idx={0} />);

    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('Click Submit')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Click Submit'));
    expect(screen.getByTitle('Hide details')).toBeInTheDocument();

    // Collapse using the chevron button (stopPropagation path)
    fireEvent.click(screen.getByTitle('Hide details'));
    expect(screen.getByTitle('Show details')).toBeInTheDocument();
  });

  it('shows empty snippet fallback when step has no snippet, annotations, or sub-steps', () => {
    const emptyStep: TestStep = {
      title: 'Empty Step',
      duration: 15,
      status: 'passed',
      annotations: [],
      attachments: [],
      error: null,
    };
    render(<StepItem step={emptyStep} idx={1} />);

    fireEvent.click(screen.getByText('Empty Step'));
    expect(screen.getByText('No code snippet available for this step.')).toBeInTheDocument();
  });

  it('renders annotations and sub-steps with snippets when expanded', () => {
    const richStep: TestStep = {
      title: 'Checkout Flow',
      duration: 250,
      status: 'passed',
      params: { payload: { a: 1 } },
      annotations: [
        { type: 'info', description: 'step note', location: null },
        { type: 'tag', description: null, location: null },
      ],
      attachments: [],
      error: null,
      subSteps: [
        {
          title: 'Fill form',
          duration: 50,
          status: 'passed',
          annotations: [],
          attachments: [],
          snippet: 'await page.fill("#name", "Ada")',
          error: null,
        },
      ],
    };
    render(<StepItem step={richStep} idx={2} />);

    expect(screen.getByText('{"a":1}')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Checkout Flow'));
    expect(screen.getByText('info:')).toBeInTheDocument();
    expect(screen.getByText('step note')).toBeInTheDocument();
    expect(screen.getByText('N/A')).toBeInTheDocument();
    expect(screen.getByText('↳ Fill form')).toBeInTheDocument();
    expect(screen.getByText('50ms')).toBeInTheDocument();
  });
});
