import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestSuite } from '@zen-reports/zen-core';

import ProjectsSection from '../src/components/projects/ProjectsSection';

const mockSuites: TestSuite[] = [
  {
    title: 'Navigation',
    cases: [
      {
        title: 'loads home page',
        parent: 'Navigation',
        fileName: 'nav.spec.ts',
        project: 'chromium',
        status: 'passed',
        duration: 1000,
        tags: [],
        steps: [],
        annotations: [],
        attachments: [],
      },
      {
        title: 'loads home page on mobile',
        parent: 'Navigation',
        fileName: 'nav.spec.ts',
        project: 'webkit',
        status: 'failed',
        duration: 1500,
        tags: [],
        steps: [],
        annotations: [],
        attachments: [],
      },
    ],
    subSuites: [],
  },
];

describe('ProjectsSection', () => {
  it('renders Projects Overview heading and project cards', () => {
    render(<ProjectsSection suites={mockSuites} />);

    expect(screen.getByRole('heading', { name: 'Projects Overview' })).toBeInTheDocument();
    expect(screen.getAllByText('chromium').length).toBeGreaterThan(0);
    expect(screen.getAllByText('webkit').length).toBeGreaterThan(0);

    const learnMoreButtons = screen.getAllByRole('button', { name: /Learn more/i });
    fireEvent.click(learnMoreButtons[0]);
    expect(screen.getByTitle('Close modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Close modal'));
  });

  it('renders cleanly with empty suites', () => {
    render(<ProjectsSection suites={[]} />);

    expect(screen.getByRole('heading', { name: 'Projects Overview' })).toBeInTheDocument();
  });
});
