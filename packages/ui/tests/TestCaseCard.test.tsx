import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestCase } from '@zen-reports/zen-core';

import TestCaseCard from '../src/components/shared/TestCaseCard';

const mockTestCase: TestCase = {
  title: 'submits order form',
  parent: 'Checkout',
  fileName: 'checkout.spec.ts',
  project: 'chromium',
  status: 'passed',
  duration: 1450,
  tags: ['@smoke'],
  steps: [
    {
      title: 'Fill shipping address',
      duration: 400,
      status: 'passed',
      annotations: [],
      attachments: [],
      error: null,
    },
  ],
  annotations: [],
  attachments: [],
};

describe('TestCaseCard', () => {
  it('renders test title, project, tags, and expands to show details', () => {
    render(<TestCaseCard testCase={mockTestCase} />);

    expect(screen.getByText('submits order form')).toBeInTheDocument();
    expect(screen.getByText('Passed')).toBeInTheDocument();
    expect(screen.getByText('@smoke')).toBeInTheDocument();

    fireEvent.click(screen.getByText('submits order form'));
    expect(screen.getByText('Fill shipping address')).toBeInTheDocument();
  });

  it('renders failed, skipped, timedOut, and interrupted status variants with retry badge', () => {
    const failedCase: TestCase = {
      ...mockTestCase,
      title: 'fails payment',
      status: 'failed',
      attempts: 3,
      tags: [],
    };
    const { rerender } = render(<TestCaseCard testCase={failedCase} />);
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('2 Retries')).toBeInTheDocument();

    rerender(<TestCaseCard testCase={{ ...failedCase, title: 'skips test', status: 'skipped' }} />);
    expect(screen.getByText('Skipped')).toBeInTheDocument();

    rerender(<TestCaseCard testCase={{ ...failedCase, title: 'times out', status: 'timedOut' }} />);
    expect(screen.getByText('Timed Out')).toBeInTheDocument();

    rerender(
      <TestCaseCard testCase={{ ...failedCase, title: 'stopped', status: 'interrupted' }} />
    );
    expect(screen.getByText('Interrupted')).toBeInTheDocument();

    rerender(
      <TestCaseCard
        testCase={{ ...failedCase, title: 'big duration', steps: [], duration: 2500 }}
      />
    );
    expect(screen.getByText('2.5s')).toBeInTheDocument();
  });

  it('toggles details via the chevron button', () => {
    render(<TestCaseCard testCase={mockTestCase} />);

    fireEvent.click(screen.getByTitle('Show details'));
    expect(screen.getByText('Fill shipping address')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Hide details'));
    expect(screen.getByTitle('Show details')).toBeInTheDocument();
  });
});
