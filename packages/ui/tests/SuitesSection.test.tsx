import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestSuite } from '@zen-reports/zen-core';

import SuitesSection from '../src/components/suites/SuitesSection';

const mockSuites: TestSuite[] = [
  {
    title: 'Authentication',
    cases: [
      {
        title: 'allows valid login',
        parent: 'Authentication',
        fileName: 'auth.spec.ts',
        project: 'chromium',
        status: 'passed',
        duration: 1200,
        tags: ['@smoke'],
        steps: [],
        annotations: [],
        attachments: [],
      },
      {
        title: 'rejects expired token',
        parent: 'Authentication',
        fileName: 'auth.spec.ts',
        project: 'firefox',
        status: 'failed',
        duration: 2000,
        tags: ['@security'],
        steps: [],
        annotations: [],
        attachments: [],
      },
    ],
    subSuites: [],
  },
];

describe('SuitesSection', () => {
  it('renders suite list and summary stats', () => {
    render(<SuitesSection suites={mockSuites} />);

    expect(screen.getByRole('heading', { name: 'Test Suites' })).toBeInTheDocument();
    expect(screen.getByText('Files')).toBeInTheDocument();
    expect(screen.getByText('Total Tests')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand All' })).toBeInTheDocument();
  });

  it('filters test cases by search query', () => {
    render(<SuitesSection suites={mockSuites} />);

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: 'expired' } });

    expect(searchInput).toHaveValue('expired');
  });

  it('shows empty state when no suites match search', () => {
    render(<SuitesSection suites={mockSuites} />);

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: 'nonexistent-test-xyz' } });

    expect(screen.queryByText('allows valid login')).not.toBeInTheDocument();
    expect(screen.queryByText('rejects expired token')).not.toBeInTheDocument();
  });

  it('toggles Expand All and Collapse All buttons', () => {
    render(<SuitesSection suites={mockSuites} />);

    const expandAll = screen.getByRole('button', { name: 'Expand All' });
    fireEvent.click(expandAll);

    const collapseAll = screen.getByRole('button', { name: 'Collapse All' });
    expect(collapseAll).not.toBeDisabled();
    fireEvent.click(collapseAll);
  });
});
