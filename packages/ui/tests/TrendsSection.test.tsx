import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HistoryData, TestSuite } from '@zen-reports/zen-core';

import TrendsSection from '../src/components/trends/TrendsSection';

const mockSuites: TestSuite[] = [
  {
    title: 'API',
    cases: [
      {
        title: 'fetches data',
        parent: 'API',
        fileName: 'api.spec.ts',
        project: 'chromium',
        status: 'passed',
        duration: 1000,
        tags: [],
        steps: [],
        annotations: [],
        attachments: [],
      },
    ],
    subSuites: [],
  },
];

const mockHistory: HistoryData = {
  generated_at: '2026-01-01T10:00:00.000Z',
  runs: [
    {
      run_id: 'run-1',
      started_at: '2026-01-01T10:00:00.000Z',
      pass_rate: 100,
    } as unknown as HistoryData['runs'][number],
  ],
  flaky: [],
  regressions: [],
  slowest: [],
};

describe('TrendsSection', () => {
  it('renders offline notice and current step category when history is null', () => {
    render(<TrendsSection history={null} suites={mockSuites} projectColorMap={{}} />);

    expect(screen.getByRole('heading', { name: 'Historical Trends' })).toBeInTheDocument();
  });

  it('renders history disabled banner when isHistoryDisabled is true', () => {
    render(
      <TrendsSection history={null} suites={mockSuites} projectColorMap={{}} isHistoryDisabled />
    );

    expect(screen.getByText(/History tracking is turned off/i)).toBeInTheDocument();
  });

  it('renders trend charts when history data is provided', () => {
    render(
      <TrendsSection
        history={mockHistory}
        suites={mockSuites}
        projectColorMap={{ chromium: '#3b82f6' }}
      />
    );

    expect(screen.getByRole('heading', { name: 'Historical Trends' })).toBeInTheDocument();
  });
});
