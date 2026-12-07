import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestSuite } from '@zen-reports/zen-core';

import SuiteView from '../src/components/suites/SuiteView';

const mockSuite: TestSuite = {
  title: 'Checkout Suite',
  cases: [
    {
      title: 'renders cart items',
      parent: 'Checkout Suite',
      fileName: 'checkout.spec.ts',
      project: 'chromium',
      status: 'passed',
      duration: 900,
      tags: ['@cart'],
      steps: [],
      annotations: [],
      attachments: [],
    },
  ],
  subSuites: [],
};

describe('SuiteView', () => {
  it('renders suite header and test cases', () => {
    render(
      <SuiteView
        suite={mockSuite}
        filterStatuses={[]}
        filterProjects={[]}
        filterTags={[]}
        filterFiles={[]}
        isOpen
      />
    );

    expect(screen.getByText('Checkout Suite')).toBeInTheDocument();
    expect(screen.getByText('renders cart items')).toBeInTheDocument();
  });

  it('filters out non-matching cases', () => {
    render(
      <SuiteView
        suite={mockSuite}
        filterStatuses={['failed']}
        filterProjects={[]}
        filterTags={[]}
        filterFiles={[]}
        isOpen
      />
    );

    expect(screen.queryByText('renders cart items')).not.toBeInTheDocument();
  });
});
