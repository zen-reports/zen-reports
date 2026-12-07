import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AppNotification, ResultSummary, TestSuite } from '@zen-reports/zen-core';

import Overview from '../src/components/dashboard/Overview';

const baseSummary: ResultSummary = {
  total: 10,
  passed: 8,
  failed: 1,
  flaky: 1,
  skipped: 0,
  timedOut: 0,
  interrupted: 0,
  duration: 12500,
  startTime: '2026-01-01T10:00:00.000Z',
  endTime: '2026-01-01T10:00:12.500Z',
  workers: 2,
  numberOfProjects: 1,
};

const baseSuites: TestSuite[] = [
  {
    title: 'Auth Suite',
    cases: [
      {
        title: 'logs in successfully',
        parent: 'Auth Suite',
        fileName: 'auth.spec.ts',
        project: 'chromium',
        status: 'passed',
        duration: 5000,
        tags: ['@smoke'],
        steps: [],
        annotations: [],
        attachments: [],
      },
      {
        title: 'handles invalid password',
        parent: 'Auth Suite',
        fileName: 'auth.spec.ts',
        project: 'chromium',
        status: 'failed',
        duration: 7500,
        tags: ['@auth'],
        steps: [],
        annotations: [],
        attachments: [],
      },
    ],
    subSuites: [],
  },
];

describe('Overview', () => {
  it('renders the Overview heading and test results hero', () => {
    render(<Overview summary={baseSummary} suites={baseSuites} />);

    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
  });

  it('renders notifications banner when notifications and handler are provided', () => {
    const onOpenNotifications = vi.fn();
    const notifications: AppNotification[] = [
      {
        id: 'notification-1',
        category: 'warning',
        title: 'Flaky test detected',
        message: '1 test flaked during this run',
        timestamp: 1767261612500,
      },
    ];

    render(
      <Overview
        summary={baseSummary}
        suites={baseSuites}
        notifications={notifications}
        unreadNotificationCount={1}
        onOpenNotifications={onOpenNotifications}
      />
    );

    expect(screen.getByText(/Flaky test detected/i)).toBeInTheDocument();
    const viewButtons = screen.getAllByRole('button');
    fireEvent.click(viewButtons[0]);
    expect(onOpenNotifications).toHaveBeenCalled();
  });

  it('omits notifications banner when notifications array is empty', () => {
    render(
      <Overview
        summary={baseSummary}
        suites={baseSuites}
        notifications={[]}
        unreadNotificationCount={0}
        onOpenNotifications={() => {}}
      />
    );

    expect(screen.queryByText(/Flaky test detected/i)).not.toBeInTheDocument();
  });
});
