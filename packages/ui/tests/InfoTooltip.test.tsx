import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { InfoTooltip } from '../src/components/shared/InfoTooltip';

describe('InfoTooltip', () => {
  it('renders the icon and the hidden tooltip text', () => {
    const { container } = render(<InfoTooltip text="How pass rate is calculated" />);

    expect(screen.getByText('How pass rate is calculated')).toBeInTheDocument();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('positions the tooltip below by default and above when position is top', () => {
    const { rerender } = render(<InfoTooltip text="Info" />);
    expect(screen.getByText('Info').className).toContain('top-full mt-2');

    rerender(<InfoTooltip text="Info" position="top" />);
    expect(screen.getByText('Info').className).toContain('bottom-full mb-2');
  });

  it('aligns the tooltip left for the first card, right for the last, and centered otherwise', () => {
    const { rerender } = render(<InfoTooltip text="Info" />);
    expect(screen.getByText('Info').className).toContain('left-1/2 -translate-x-1/2');

    rerender(<InfoTooltip text="Info" isFirst />);
    expect(screen.getByText('Info').className).toContain('left-0 translate-x-0');

    rerender(<InfoTooltip text="Info" isLast />);
    expect(screen.getByText('Info').className).toContain('right-0 translate-x-0');
  });

  it('is keyboard accessible and reveals the tooltip on focus', () => {
    const { container } = render(<InfoTooltip text="Storage details" />);

    const trigger = container.querySelector('div[tabindex="0"]');
    expect(trigger).not.toBeNull();
    expect(trigger).toHaveAttribute('aria-label', 'Storage details');
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Storage details').className).toContain('group-focus-within:block');
  });
});
