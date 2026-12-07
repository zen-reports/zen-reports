import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ReportData } from '@zen-reports/zen-core';

import { useNotifications } from '../src/hooks/useNotifications';

const STORAGE_KEY = 'zen:notifications:preferences';

/**
 * Builds a minimal report payload carrying the given configuration warnings.
 *
 * @param configWarnings - List of raw warning strings from the test run.
 * @returns ReportData fixture for the hook.
 */
function makeReportData(configWarnings: string[]): ReportData {
  return {
    testRun: {
      summary: {},
      testRunName: 'run-1',
      configWarnings,
    },
  } as unknown as ReportData;
}

describe('useNotifications', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('returns an empty list when there is no report data', () => {
    const { result } = renderHook(() => useNotifications(null, null));

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.totalCount).toBe(0);
  });

  it('extracts run-scoped config warnings with the right categories', () => {
    const { result } = renderHook(() =>
      useNotifications(makeReportData(['info: verbose enabled', 'missing reporter']), 'run-1')
    );

    const [info, warning] = result.current.notifications;
    expect(result.current.totalCount).toBe(2);
    expect(info.category).toBe('info');
    expect(info.message).toBe('verbose enabled');
    expect(info.runId).toBe('run-1');
    expect(warning.category).toBe('warning');
    expect(warning.message).toBe('missing reporter');
  });

  it('tracks unread counts and toggles read state per notification', () => {
    const { result } = renderHook(() => useNotifications(makeReportData(['a', 'b']), 'run-1'));
    const [first, second] = result.current.notifications;

    expect(result.current.unreadCount).toBe(2);
    expect(result.current.isRead(first.id)).toBe(false);

    act(() => result.current.toggleRead(first.id));
    expect(result.current.isRead(first.id)).toBe(true);
    expect(result.current.unreadCount).toBe(1);
    expect(result.current.isRead(second.id)).toBe(false);

    act(() => result.current.toggleRead(first.id));
    expect(result.current.isRead(first.id)).toBe(false);
    expect(result.current.unreadCount).toBe(2);
  });

  it('marks every notification as read with markAllAsRead', () => {
    const { result } = renderHook(() => useNotifications(makeReportData(['a', 'b', 'c']), 'run-1'));

    act(() => result.current.markAllAsRead());

    expect(result.current.unreadCount).toBe(0);
    for (const n of result.current.notifications) {
      expect(result.current.isRead(n.id)).toBe(true);
    }
  });

  it('persists read state to localStorage and restores it on remount', () => {
    const data = makeReportData(['a', 'b']);
    const { result, unmount } = renderHook(() => useNotifications(data, 'run-1'));
    const [first] = result.current.notifications;

    act(() => result.current.toggleRead(first.id));
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain(first.id);
    unmount();

    const { result: reloaded } = renderHook(() => useNotifications(data, 'run-1'));
    expect(reloaded.current.isRead(first.id)).toBe(true);
    expect(reloaded.current.unreadCount).toBe(1);
  });
});
