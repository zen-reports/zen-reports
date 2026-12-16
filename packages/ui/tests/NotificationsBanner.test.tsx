import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '@zen-reports/zen-core';

import NotificationsBanner from '../src/components/shared/NotificationsBanner';

const timestamp = 1767261612500;

describe('NotificationsBanner', () => {
  it('renders nothing when there are no notifications', () => {
    const { container } = render(
      <NotificationsBanner notifications={[]} unreadCount={0} onOpenNotifications={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('surfaces an error notice as the primary headline', () => {
    const notifications: AppNotification[] = [
      {
        id: 'notice-error',
        category: 'error',
        title: 'System Alert',
        message: 'History write failed; run preserved in pending-runs sidecar.',
        timestamp,
      },
    ];

    render(
      <NotificationsBanner
        notifications={notifications}
        unreadCount={1}
        onOpenNotifications={vi.fn()}
      />
    );

    expect(screen.getByText(/History write failed/i)).toBeInTheDocument();
  });

  it('prioritizes an error headline over a warning when both are present', () => {
    const notifications: AppNotification[] = [
      {
        id: 'notice-warning',
        category: 'warning',
        title: 'System Alert',
        message: 'Remote history ingestion server unreachable.',
        timestamp,
      },
      {
        id: 'notice-error',
        category: 'error',
        title: 'System Alert',
        message: 'History write failed after retries.',
        timestamp,
      },
    ];

    render(
      <NotificationsBanner
        notifications={notifications}
        unreadCount={2}
        onOpenNotifications={vi.fn()}
      />
    );

    // Error is the highest severity, so its message becomes the headline...
    expect(screen.getByText(/History write failed after retries/i)).toBeInTheDocument();
    // ...and the warning is folded into the "+1 more" count instead of shown.
    expect(screen.queryByText(/Remote history ingestion server unreachable/i)).toBeNull();
    expect(screen.getByText(/\+1 more notice/)).toBeInTheDocument();
  });
});
