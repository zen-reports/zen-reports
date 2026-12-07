import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestSuite } from '@zen-reports/zen-core';

import FilesSection from '../src/components/files/FilesSection';

const mockSuites: TestSuite[] = [
  {
    title: 'Auth',
    cases: [
      {
        title: 'logs in',
        parent: 'Auth',
        fileName: 'auth.spec.ts',
        project: 'chromium',
        status: 'passed',
        duration: 1200,
        tags: [],
        steps: [],
        annotations: [],
        attachments: [],
      },
      {
        title: 'logs out',
        parent: 'Auth',
        fileName: 'auth.spec.ts',
        project: 'chromium',
        status: 'failed',
        duration: 800,
        tags: [],
        steps: [],
        annotations: [],
        attachments: [],
      },
    ],
    subSuites: [],
  },
];

describe('FilesSection', () => {
  it('renders empty state when suites array is empty', () => {
    render(<FilesSection suites={[]} />);

    expect(screen.getByRole('heading', { name: 'Files' })).toBeInTheDocument();
    expect(screen.getByText('No file data available for current run')).toBeInTheDocument();
  });

  it('renders file metrics and file summary when suites are provided', () => {
    render(<FilesSection suites={mockSuites} testRunName="Run #42" />);

    expect(screen.getByRole('heading', { name: 'Files' })).toBeInTheDocument();
    expect(screen.getByText('Test Results by File')).toBeInTheDocument();
  });
});
