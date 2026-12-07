import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import StatusCountBadge from '../src/components/shared/StatusCountBadge';

describe('StatusCountBadge', () => {
  it('renders the count inside a status-styled badge', () => {
    render(<StatusCountBadge count={7} type="failed" />);

    expect(screen.getByText('7')).toBeInTheDocument();
  });

  it('renders a muted zero placeholder when count is 0 and zero badges are hidden', () => {
    render(<StatusCountBadge count={0} type="passed" />);

    const zero = screen.getByText('0');
    expect(zero.className).toContain('text-text-muted-soft');
    expect(zero.className).not.toContain('ring-1');
  });

  it('shows a zero badge when showZeroBadge is enabled', () => {
    render(<StatusCountBadge count={0} type="passed" showZeroBadge />);

    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('0').className).toContain('ring-1');
  });

  it('merges an extra className onto the badge', () => {
    render(<StatusCountBadge count={3} type="passed" className="text-lg" />);

    expect(screen.getByText('3').className).toContain('text-lg');
  });
});
