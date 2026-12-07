import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StatusPill } from '../src/components/shared/StatusPill';

describe('StatusPill', () => {
  it('renders the friendly label for each known status', () => {
    const { container } = render(
      <>
        <StatusPill status="passed" />
        <StatusPill status="failed" />
        <StatusPill status="timedOut" />
        <StatusPill status="interrupted" />
        <StatusPill status="skipped" />
        <StatusPill status="flaky" />
      </>
    );

    expect(screen.getByText('Passed')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Timed Out')).toBeInTheDocument();
    expect(screen.getByText('Interrupted')).toBeInTheDocument();
    expect(screen.getByText('Skipped')).toBeInTheDocument();
    expect(screen.getByText('Flaky')).toBeInTheDocument();
    expect(container.querySelectorAll('span')).toHaveLength(6);
  });

  it('falls back to the raw status string for unknown statuses', () => {
    render(<StatusPill status="unknown-status" />);

    expect(screen.getByText('unknown-status')).toBeInTheDocument();
  });

  it('shows the tooltip text on hover', () => {
    render(<StatusPill status="failed" tooltip="12 cases failed" />);

    expect(screen.getByTitle('12 cases failed')).toBeInTheDocument();
  });

  it('merges an extra className onto the pill', () => {
    render(<StatusPill status="passed" className="text-lg" />);

    expect(screen.getByText('Passed').className).toContain('text-lg');
  });
});
