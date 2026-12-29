import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import DropdownSelect from '../src/components/shared/DropdownSelect';

const OPTIONS = [
  { value: 'auto', label: 'Local SQLite (default)' },
  { value: 'enabled', label: 'Local SQLite (customizable)' },
  { value: 'disabled', label: 'Disabled (Single-run only)' },
  { value: 'remote', label: 'Remote Zen Server / Team Hosting' },
] as const;

/**
 * Creates a DOMRect-like object for geometry mocks in unit tests.
 *
 * @param top - Top edge offset in pixels.
 * @param height - Element height in pixels.
 * @returns DOMRect object matching the specified vertical bounds.
 */
function makeRect(top: number, height: number): DOMRect {
  return {
    x: 0,
    y: top,
    top,
    left: 0,
    width: 200,
    height,
    right: 200,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

describe('DropdownSelect placement', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens below by default', () => {
    render(
      <DropdownSelect
        value="auto"
        options={OPTIONS}
        onChange={() => {}}
        ariaLabel="History recording mode"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'History recording mode' }));
    const menu = screen.getByRole('menu', { name: 'History recording mode' });
    expect(menu.className).toContain('top-full');
    expect(menu.className).toContain('mt-1.5');
    expect(menu.className).toContain('origin-top');
    expect(menu.className).not.toContain('bottom-full');
  });

  it('opens above when placement="top"', () => {
    render(
      <DropdownSelect
        value="auto"
        options={OPTIONS}
        onChange={() => {}}
        ariaLabel="History recording mode"
        placement="top"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'History recording mode' }));
    const menu = screen.getByRole('menu', { name: 'History recording mode' });
    expect(menu.className).toContain('bottom-full');
    expect(menu.className).toContain('mb-1.5');
    expect(menu.className).toContain('origin-bottom');
    expect(menu.className).not.toContain('top-full');
  });

  it('opens above in auto mode when clipped below by a scroll container, and below when space fits', () => {
    const { container } = render(
      <div data-testid="scroll-container" style={{ overflowY: 'auto' }}>
        <DropdownSelect
          value="auto"
          options={OPTIONS}
          onChange={() => {}}
          ariaLabel="History recording mode"
          placement="auto"
        />
      </div>
    );

    const scrollContainer = container.querySelector('[data-testid="scroll-container"]')!;
    const trigger = screen.getByRole('button', { name: 'History recording mode' });

    let containerHeight = 520;
    Object.defineProperty(scrollContainer, 'clientHeight', {
      configurable: true,
      get: () => containerHeight,
    });
    vi.spyOn(scrollContainer, 'getBoundingClientRect').mockImplementation(() =>
      makeRect(50, containerHeight)
    );
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(makeRect(490, 30));
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(140);

    // Space below: (50 + 520) - (490 + 30) = 50px < 146px; space above: 490 - 50 = 440px -> opens above
    fireEvent.click(trigger);
    const upwardMenu = screen.getByRole('menu', { name: 'History recording mode' });
    expect(upwardMenu.className).toContain('bottom-full');
    expect(upwardMenu.className).toContain('mb-1.5');
    expect(upwardMenu.className).toContain('origin-bottom');

    // Close, grow container height (simulating Remote mode content below), reopen
    fireEvent.click(trigger);
    containerHeight = 760;
    // Space below: (50 + 760) - (490 + 30) = 290px >= 146px -> opens below
    fireEvent.click(trigger);
    const downwardMenu = screen.getByRole('menu', { name: 'History recording mode' });
    expect(downwardMenu.className).toContain('top-full');
    expect(downwardMenu.className).toContain('mt-1.5');
    expect(downwardMenu.className).toContain('origin-top');
  });

  it('stays below in auto mode when clipped below but space above is not greater', () => {
    const { container } = render(
      <div data-testid="scroll-container" style={{ overflowY: 'hidden' }}>
        <DropdownSelect
          value="auto"
          options={OPTIONS}
          onChange={() => {}}
          ariaLabel="History recording mode"
          placement="auto"
        />
      </div>
    );

    const scrollContainer = container.querySelector('[data-testid="scroll-container"]')!;
    const trigger = screen.getByRole('button', { name: 'History recording mode' });

    Object.defineProperty(scrollContainer, 'clientTop', { configurable: true, value: 4 });
    Object.defineProperty(scrollContainer, 'clientHeight', { configurable: true, value: 120 });
    vi.spyOn(scrollContainer, 'getBoundingClientRect').mockReturnValue(makeRect(100, 128));
    // innerTop = 104, innerBottom = 224 -> spaceAbove = 140 - 104 = 36, spaceBelow = 224 - 170 = 54
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(makeRect(140, 30));
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(140);

    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'History recording mode' }).className).toContain(
      'top-full'
    );
  });

  it('intersects nested clipping ancestors and stops walking at position: fixed', () => {
    const { container } = render(
      <div data-testid="outer-clip" style={{ overflowY: 'hidden' }}>
        <div data-testid="fixed-shell" style={{ position: 'fixed', overflowY: 'auto' }}>
          <DropdownSelect
            value="auto"
            options={OPTIONS}
            onChange={() => {}}
            ariaLabel="History recording mode"
            placement="auto"
          />
        </div>
      </div>
    );

    const outerClip = container.querySelector('[data-testid="outer-clip"]')!;
    const fixedShell = container.querySelector('[data-testid="fixed-shell"]')!;
    const trigger = screen.getByRole('button', { name: 'History recording mode' });

    // Outer clip would falsely clamp clipBottom to 300px if the walk crossed the fixed shell.
    Object.defineProperty(outerClip, 'clientHeight', { configurable: true, value: 200 });
    vi.spyOn(outerClip, 'getBoundingClientRect').mockReturnValue(makeRect(100, 200));
    Object.defineProperty(fixedShell, 'clientHeight', { configurable: true, value: 600 });
    vi.spyOn(fixedShell, 'getBoundingClientRect').mockReturnValue(makeRect(0, 600));
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(makeRect(260, 30));
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(140);
    vi.stubGlobal('innerHeight', 800);

    try {
      // Relative to fixedShell: spaceBelow = 600 - 290 = 310px >= 146px -> opens below
      fireEvent.click(trigger);
      expect(screen.getByRole('menu', { name: 'History recording mode' }).className).toContain(
        'top-full'
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('opens above in auto mode when clipped by the viewport with no scrolling ancestor', () => {
    render(
      <DropdownSelect
        value="auto"
        options={OPTIONS}
        onChange={() => {}}
        ariaLabel="History recording mode"
        placement="auto"
      />
    );

    const trigger = screen.getByRole('button', { name: 'History recording mode' });
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(makeRect(540, 30));
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(140);
    vi.stubGlobal('innerHeight', 600);

    try {
      // spaceBelow = 600 - 570 = 30px < 146px; spaceAbove = 540px -> opens above
      fireEvent.click(trigger);
      expect(screen.getByRole('menu', { name: 'History recording mode' }).className).toContain(
        'bottom-full'
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('falls back to opening below in auto mode when menu height is unmeasured', () => {
    render(
      <DropdownSelect
        value="auto"
        options={OPTIONS}
        onChange={() => {}}
        ariaLabel="History recording mode"
        placement="auto"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'History recording mode' }));
    expect(screen.getByRole('menu', { name: 'History recording mode' }).className).toContain(
      'top-full'
    );
  });
});
