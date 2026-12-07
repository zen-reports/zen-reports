import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import StatCard from '../src/components/shared/StatCard';

describe('StatCard', () => {
  it('renders the label and the value', () => {
    render(<StatCard label="Passed" value={12} />);

    expect(screen.getByText('Passed')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('defaults the value title to the string value, with an explicit title overriding it', () => {
    const { unmount } = render(<StatCard label="Passed" value="12" />);
    expect(screen.getByText('12').title).toBe('12');
    unmount();

    render(<StatCard label="Passed" value="12" title="Twelve passes" />);
    expect(screen.getByText('12').title).toBe('Twelve passes');
  });

  it('shows the tooltip text when a description is provided', () => {
    render(<StatCard label="Passed" value={12} description="Number of passing cases" />);

    expect(screen.getByText('Number of passing cases')).toBeInTheDocument();
  });

  it('renders the subtext badge with subtextTitle overriding the default title', () => {
    const { unmount } = render(<StatCard label="Passed" value={12} subtext="fast" />);
    expect(screen.getByText('fast').title).toBe('fast');
    unmount();

    render(<StatCard label="Passed" value={12} subtext="fast" subtextTitle="Fast run" />);
    expect(screen.getByText('fast').title).toBe('Fast run');
  });

  it('omits the subtext badge when no subtext is provided', () => {
    const { container } = render(<StatCard label="Passed" value={12} />);

    expect(container.querySelector('span.rounded-full')).toBeNull();
  });
});
