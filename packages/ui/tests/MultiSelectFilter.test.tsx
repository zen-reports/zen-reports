import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import MultiSelectFilter, { FilterCountBadge } from '../src/components/shared/MultiSelectFilter';

describe('MultiSelectFilter', () => {
  it('renders FilterCountBadge only when count > 0', () => {
    const { container, rerender } = render(<FilterCountBadge count={0} />);
    expect(container.firstChild).toBeNull();

    rerender(<FilterCountBadge count={3} />);
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('opens dropdown, toggles an option, and calls onApply', () => {
    const onApply = vi.fn();
    render(
      <MultiSelectFilter
        label="Project"
        options={['chromium', 'firefox', 'webkit']}
        selectedOptions={['chromium']}
        onApply={onApply}
        getDisplayValue={(opts) => `Project (${opts.length})`}
        showSearch
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Project \(1\)/i }));
    expect(screen.getByText('firefox')).toBeInTheDocument();

    fireEvent.click(screen.getByText('firefox'));
    fireEvent.click(screen.getByRole('button', { name: /Apply/i }));
    expect(onApply).toHaveBeenCalledWith(['chromium', 'firefox']);
  });
});
