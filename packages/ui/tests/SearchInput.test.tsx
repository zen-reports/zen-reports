import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import SearchInput from '../src/components/shared/SearchInput';

describe('SearchInput', () => {
  it('renders the controlled value with the default placeholder', () => {
    render(<SearchInput value="" onChange={() => {}} />);

    expect(screen.getByPlaceholderText('Search...')).toHaveValue('');
  });

  it('calls onChange with the new value when the input changes', () => {
    const onChange = vi.fn();
    render(<SearchInput value="" onChange={onChange} />);

    fireEvent.change(screen.getByPlaceholderText('Search...'), { target: { value: 'abc' } });
    expect(onChange).toHaveBeenCalledWith('abc');
  });

  it('shows the clear button only when there is a value, and clearing calls onChange and onClear', () => {
    const onChange = vi.fn();
    const onClear = vi.fn();
    const { rerender } = render(<SearchInput value="" onChange={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();

    rerender(<SearchInput value="abc" onChange={onChange} onClear={onClear} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onChange).toHaveBeenCalledWith('');
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('disables the input and the clear button when disabled', () => {
    render(<SearchInput value="abc" onChange={() => {}} disabled />);

    expect(screen.getByPlaceholderText('Search...')).toBeDisabled();
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('renders a custom icon in place of the default search icon', () => {
    const { container } = render(
      <SearchInput value="" onChange={() => {}} icon={<svg data-testid="custom-icon" />} />
    );

    expect(container.querySelector('[data-testid="custom-icon"]')).not.toBeNull();
  });
});
