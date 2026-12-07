import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Toast from '../src/components/shared/Toast';

describe('Toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders nothing when there is no notification', () => {
    const { container } = render(<Toast notification={null} onDismiss={() => {}} />);

    expect(container.firstChild).toBeNull();
  });

  it('renders the title and message inside a polite live region', () => {
    render(
      <Toast
        notification={{ id: 't1', type: 'info', title: 'Synced', message: 'Report data refreshed' }}
        onDismiss={() => {}}
      />
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText('Synced')).toBeInTheDocument();
    expect(screen.getByText('Report data refreshed')).toBeInTheDocument();
  });

  it('calls onDismiss when the dismiss button is clicked', () => {
    const onDismiss = vi.fn();
    render(
      <Toast notification={{ id: 't1', type: 'info', title: 'Synced' }} onDismiss={onDismiss} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('auto-dismisses after the default 3.2s duration', () => {
    const onDismiss = vi.fn();
    render(
      <Toast notification={{ id: 't1', type: 'info', title: 'Synced' }} onDismiss={onDismiss} />
    );

    act(() => {
      vi.advanceTimersByTime(3199);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('uses a longer auto-dismiss duration for error toasts', () => {
    const onDismiss = vi.fn();
    render(
      <Toast notification={{ id: 't1', type: 'error', title: 'Failed' }} onDismiss={onDismiss} />
    );

    act(() => {
      vi.advanceTimersByTime(3200);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1300);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('respects an explicit duration', () => {
    const onDismiss = vi.fn();
    render(
      <Toast
        notification={{ id: 't1', type: 'info', title: 'Synced', duration: 1000 }}
        onDismiss={onDismiss}
      />
    );

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('pauses the auto-dismiss timer while the toast is hovered', () => {
    const onDismiss = vi.fn();
    render(
      <Toast notification={{ id: 't1', type: 'success', title: 'Copied' }} onDismiss={onDismiss} />
    );
    const toast = screen.getByRole('status');

    fireEvent.mouseEnter(toast);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.mouseLeave(toast);
    act(() => {
      vi.advanceTimersByTime(3200);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
