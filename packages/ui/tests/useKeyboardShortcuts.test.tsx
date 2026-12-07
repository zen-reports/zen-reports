import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useKeyboardShortcuts, type ShortcutHandlers } from '../src/hooks/useKeyboardShortcuts';

/**
 * Creates a fresh object of spy callbacks for every shortcut handler.
 *
 * @returns ShortcutHandlers backed by vi.fn() spies.
 */
function makeHandlers(): ShortcutHandlers {
  return {
    onToggleSidebar: vi.fn(),
    onSelectTabByIndex: vi.fn(),
    onNextTab: vi.fn(),
    onPrevTab: vi.fn(),
    onToggleDarkMode: vi.fn(),
    onCycleTheme: vi.fn(),
    onOpenRunSwitcher: vi.fn(),
    onOpenRunSwitcherQuick: vi.fn(),
    onOpenConfigGenerator: vi.fn(),
    onOpenNotifications: vi.fn(),
    onOpenHelp: vi.fn(),
    onCopyCommit: vi.fn(),
    onCopyBranch: vi.fn(),
    onOpenWebsite: vi.fn(),
    onFocusSearch: vi.fn(),
    onScrollToTop: vi.fn(),
    onPrevPage: vi.fn(),
    onNextPage: vi.fn(),
    onExpandAll: vi.fn(),
    onCollapseAll: vi.fn(),
    isModalOpen: false,
  };
}

/**
 * Dispatches a window keydown event for the given key.
 *
 * @param key - KeyboardEvent key value to dispatch.
 * @param init - Additional KeyboardEventInit properties (modifiers, etc.).
 * @returns The dispatched event (usable to assert defaultPrevented).
 */
function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
}

describe('useKeyboardShortcuts', () => {
  it('maps digit keys 1-8 to tab indices and prevents default', () => {
    const handlers = makeHandlers();
    renderHook(() => useKeyboardShortcuts(handlers));

    const event = press('3');
    expect(handlers.onSelectTabByIndex).toHaveBeenCalledWith(2);
    expect(event.defaultPrevented).toBe(true);
  });

  it('cycles to previous and next tabs with [ and ]', () => {
    const handlers = makeHandlers();
    renderHook(() => useKeyboardShortcuts(handlers));

    press('[');
    press(']');
    expect(handlers.onPrevTab).toHaveBeenCalledTimes(1);
    expect(handlers.onNextTab).toHaveBeenCalledTimes(1);
  });

  it('dispatches single-key action shortcuts', () => {
    const handlers = makeHandlers();
    renderHook(() => useKeyboardShortcuts(handlers));

    const keys = ['\\', 'd', 't', 'c', 'o', '/', 'q', 'f', 'g', 'b', 'z', 'r', '?'];
    for (const key of keys) {
      press(key);
    }

    expect(handlers.onToggleSidebar).toHaveBeenCalledTimes(1);
    expect(handlers.onToggleDarkMode).toHaveBeenCalledTimes(1);
    expect(handlers.onCycleTheme).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenConfigGenerator).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenNotifications).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenRunSwitcher).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenRunSwitcherQuick).toHaveBeenCalledTimes(1);
    expect(handlers.onFocusSearch).toHaveBeenCalledTimes(1);
    expect(handlers.onCopyCommit).toHaveBeenCalledTimes(1);
    expect(handlers.onCopyBranch).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenWebsite).toHaveBeenCalledTimes(1);
    expect(handlers.onScrollToTop).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenHelp).toHaveBeenCalledTimes(1);
  });

  it('handles page navigation keys (p/ArrowLeft, n/ArrowRight)', () => {
    const handlers = makeHandlers();
    renderHook(() => useKeyboardShortcuts(handlers));

    press('p');
    press('ArrowLeft');
    press('n');
    press('ArrowRight');
    expect(handlers.onPrevPage).toHaveBeenCalledTimes(2);
    expect(handlers.onNextPage).toHaveBeenCalledTimes(2);
  });

  it('only fires expand/collapse when handlers are provided', () => {
    const withHandlers = makeHandlers();
    const { unmount } = renderHook(() => useKeyboardShortcuts(withHandlers));
    press('x');
    press('s');
    expect(withHandlers.onExpandAll).toHaveBeenCalledTimes(1);
    expect(withHandlers.onCollapseAll).toHaveBeenCalledTimes(1);
    unmount();

    const withoutHandlers = makeHandlers();
    delete withoutHandlers.onExpandAll;
    delete withoutHandlers.onCollapseAll;
    renderHook(() => useKeyboardShortcuts(withoutHandlers));

    const expandEvent = press('x');
    expect(expandEvent.defaultPrevented).toBe(false);
    expect(expandEvent.defaultPrevented).toBe(false);
  });

  it('ignores shortcuts while modifier keys are held', () => {
    const handlers = makeHandlers();
    renderHook(() => useKeyboardShortcuts(handlers));

    press('d', { ctrlKey: true });
    press('d', { metaKey: true });
    press('d', { altKey: true });
    expect(handlers.onToggleDarkMode).not.toHaveBeenCalled();
  });

  it('ignores navigation shortcuts while a modal is open', () => {
    const handlers = makeHandlers();
    handlers.isModalOpen = true;
    renderHook(() => useKeyboardShortcuts(handlers));

    press('d');
    press('\\');
    expect(handlers.onToggleDarkMode).not.toHaveBeenCalled();
    expect(handlers.onToggleSidebar).not.toHaveBeenCalled();
  });

  it('ignores shortcuts while typing in an input element', () => {
    const handlers = makeHandlers();
    renderHook(() => useKeyboardShortcuts(handlers));

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    expect(handlers.onToggleDarkMode).not.toHaveBeenCalled();
    input.remove();
  });

  it('removes the listener on unmount', () => {
    const handlers = makeHandlers();
    const { unmount } = renderHook(() => useKeyboardShortcuts(handlers));
    unmount();

    press('d');
    expect(handlers.onToggleDarkMode).not.toHaveBeenCalled();
  });
});
