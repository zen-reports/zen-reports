import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestSuite } from '@zen-reports/zen-core';

import TestSuiteNode from '../src/components/suites/TestSuiteNode';

const mockSuite: TestSuite = {
  title: 'Auth Suite',
  cases: [
    {
      title: 'logs in with valid credentials',
      parent: 'Auth Suite',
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
      title: 'rejects invalid password',
      parent: 'Auth Suite',
      fileName: 'auth.spec.ts',
      project: 'firefox',
      status: 'failed',
      duration: 800,
      tags: ['@security'],
      steps: [],
      annotations: [],
      attachments: [],
    },
  ],
  subSuites: [
    {
      title: 'OAuth SubSuite',
      cases: [
        {
          title: 'authenticates via GitHub',
          parent: 'OAuth SubSuite',
          fileName: 'oauth.spec.ts',
          project: 'chromium',
          status: 'passed',
          duration: 1500,
          tags: ['@oauth'],
          steps: [],
          annotations: [],
          attachments: [],
        },
      ],
      subSuites: [],
    },
  ],
};

describe('TestSuiteNode', () => {
  it('renders suite title and expands to show test cases and sub-suites', () => {
    render(
      <TestSuiteNode
        suite={mockSuite}
        filterStatuses={[]}
        filterProjects={[]}
        filterTags={[]}
        filterFiles={[]}
        forceOpen
      />
    );

    expect(screen.getByText('Auth Suite')).toBeInTheDocument();
    expect(screen.getByText('logs in with valid credentials')).toBeInTheDocument();
    expect(screen.getByText('rejects invalid password')).toBeInTheDocument();
    expect(screen.getByText('OAuth SubSuite')).toBeInTheDocument();
  });

  it('filters cases by status and project', () => {
    render(
      <TestSuiteNode
        suite={mockSuite}
        filterStatuses={['failed']}
        filterProjects={['firefox']}
        filterTags={[]}
        filterFiles={[]}
        forceOpen
      />
    );

    expect(screen.getByText('rejects invalid password')).toBeInTheDocument();
    expect(screen.queryByText('logs in with valid credentials')).not.toBeInTheDocument();
  });
});
