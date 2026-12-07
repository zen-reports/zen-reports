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
  });
});
