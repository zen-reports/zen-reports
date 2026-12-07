import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PassRateBadge } from '../src/components/shared/PassRateBadge';

describe('PassRateBadge', () => {
  it('renders a placeholder when passRate is null', () => {
    render(<PassRateBadge passRate={null} />);

    expect(screen.getByText('-')).toBeInTheDocument();
  });

  it('uses the success color band at 90% and above', () => {
    render(<PassRateBadge passRate={90} />);

    expect(screen.getByText('90%').className).toContain('bg-success-50');
  });

  it('uses the warning color band between 60% and 89%', () => {
    render(<PassRateBadge passRate={75} />);

    expect(screen.getByText('75%').className).toContain('bg-warning-50');
  });

  it('uses the danger color band below 60%', () => {
    render(<PassRateBadge passRate={42} />);

    expect(screen.getByText('42%').className).toContain('bg-red-50');
  });

  it('merges an extra className onto the badge', () => {
    render(<PassRateBadge passRate={75} className="mx-2" />);

    expect(screen.getByText('75%').className).toContain('mx-2');
  });
});
