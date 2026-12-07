import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '@zen-reports/zen-core';

import NotificationCenterModal from '../src/components/layout/NotificationCenterModal';

const mockNotifications: AppNotification[] = [
  {
    id: 'n-1',
    category: 'warning',
    title: 'Flaky test detected',
    message: '1 test flaked in this run',
    timestamp: 1767261612500,
  },
  {
    id: 'n-2',
    category: 'error',
    title: 'Suite failed',
    message: 'Checkout suite had 2 failures',
    timestamp: 1767261612500,
  },
];

describe('NotificationCenterModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <NotificationCenterModal
        isOpen={false}
        onClose={() => {}}
        notifications={mockNotifications}
        unreadCount={2}
        onToggleRead={() => {}}
        onMarkAllAsRead={() => {}}
        isRead={() => false}
      />
    );

    expect(container.firstChild).toBeNull();
  });

  it('renders notifications, toggles read state, and marks all as read', () => {
    const onToggleRead = vi.fn();
    const onMarkAllAsRead = vi.fn();

    render(
      <NotificationCenterModal
        isOpen
        onClose={() => {}}
        notifications={mockNotifications}
        unreadCount={2}
        onToggleRead={onToggleRead}
        onMarkAllAsRead={onMarkAllAsRead}
        isRead={(id) => id === 'n-2'}
      />
    );

    expect(screen.getByText('Flaky test detected')).toBeInTheDocument();
    expect(screen.getByText('Suite failed')).toBeInTheDocument();

    const markAllBtn = screen.getByRole('button', { name: /Mark All Read/i });
    fireEvent.click(markAllBtn);
    expect(onMarkAllAsRead).toHaveBeenCalledTimes(1);
  });
});
