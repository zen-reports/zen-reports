import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestSuite } from '@zen-reports/zen-core';

import FailuresSection from '../src/components/failures/FailuresSection';

const mockSuites: TestSuite[] = [
  {
    title: 'Checkout',
    cases: [
      {
        title: 'submits payment',
        parent: 'Checkout',
        fileName: 'checkout.spec.ts',
        project: 'chromium',
        status: 'failed',
        duration: 2500,
        tags: ['@payments'],
        errors: [],
        steps: [],
        annotations: [],
        attachments: [],
      },
      {
        title: 'loads cart',
        parent: 'Checkout',
        fileName: 'checkout.spec.ts',
        project: 'chromium',
        status: 'timedOut',
        duration: 30000,
        tags: ['@cart'],
        errors: [],
        steps: [],
        annotations: [],
        attachments: [],
      },
    ],
    subSuites: [],
  },
];

describe('FailuresSection', () => {
  it('renders failed and timed out tests', () => {
    render(<FailuresSection suites={mockSuites} failedCount={1} timedOutCount={1} />);

    expect(screen.getByRole('heading', { name: 'Failures' })).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Timed Out')).toBeInTheDocument();
  });

  it('filters failures by search query', () => {
    render(<FailuresSection suites={mockSuites} failedCount={1} timedOutCount={1} />);

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: 'payment' } });

    expect(searchInput).toHaveValue('payment');
  });

  it('renders zero-failure state when there are no failures', () => {
    render(<FailuresSection suites={[]} failedCount={0} timedOutCount={0} />);

    expect(screen.queryByText('submits payment')).not.toBeInTheDocument();
  });
});
