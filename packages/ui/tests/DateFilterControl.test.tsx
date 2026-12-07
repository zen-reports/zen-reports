import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import DateFilterControl from '../src/components/shared/DateFilterControl';

describe('DateFilterControl', () => {
  it('opens dropdown, selects a preset, and calls onFilterChange', () => {
    const onFilterChange = vi.fn();
    render(
      <DateFilterControl
        onFilterChange={onFilterChange}
        availableTimestamps={['2026-01-10T10:00:00.000Z', '2026-01-15T10:00:00.000Z']}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Last 7 Days/i }));
    expect(onFilterChange).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Last 30 Days/i }));
    fireEvent.click(screen.getByRole('button', { name: /Last 90 Days/i }));
    fireEvent.click(screen.getByRole('button', { name: /Month/i }));
    fireEvent.click(screen.getByRole('button', { name: /Date Range/i }));
    fireEvent.click(screen.getByRole('button', { name: /All Time/i }));
  });
});
