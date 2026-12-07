import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import DatePicker from '../src/components/shared/DatePicker';

describe('DatePicker', () => {
  it('renders formatted value and opens calendar popover on click', () => {
    const onChange = vi.fn();
    render(<DatePicker value="2026-01-15" onChange={onChange} placeholder="Select date" />);

    const trigger = screen.getByRole('button');
    fireEvent.click(trigger);

    expect(screen.getByText('January 2026')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '20' }));
    expect(onChange).toHaveBeenCalledWith('2026-01-20');
  });

  it('navigates between months', () => {
    render(<DatePicker value="2026-03-10" onChange={() => {}} />);

    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('March 2026')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Next month'));
    expect(screen.getByText('April 2026')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Previous month'));
    expect(screen.getByText('March 2026')).toBeInTheDocument();
  });
});
