import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PaginationFooter } from '../src/components/pagination/PaginationFooter';

const baseProps = {
  label: 'files',
  total: 55,
  start: 0,
  pageLength: 10,
  currentPage: 1,
  totalPages: 6,
  onPageChange: vi.fn(),
};

describe('PaginationFooter', () => {
  it('renders nothing when there are no items', () => {
    const { container } = render(
      <PaginationFooter {...baseProps} total={0} pageLength={0} totalPages={0} />
    );

    expect(container.firstChild).toBeNull();
  });

  it('shows the visible item range and total count', () => {
    render(<PaginationFooter {...baseProps} start={10} currentPage={2} />);

    expect(screen.getByText('11–20')).toBeInTheDocument();
    expect(screen.getByText('55')).toBeInTheDocument();
  });

  it('disables the previous button on the first page', () => {
    render(<PaginationFooter {...baseProps} />);

    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  });

  it('disables the next button on the last page', () => {
    render(<PaginationFooter {...baseProps} currentPage={6} />);

    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('commits an in-bounds page number typed in the page input', () => {
    const onPageChange = vi.fn();
    render(<PaginationFooter {...baseProps} onPageChange={onPageChange} />);
    const input = screen.getByLabelText('Page number') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onPageChange).toHaveBeenCalledWith(3);
    expect(input.value).toBe('3');
  });

  it('clamps an out-of-bounds page number to the last page on Enter', () => {
    const onPageChange = vi.fn();
    render(<PaginationFooter {...baseProps} onPageChange={onPageChange} />);
    const input = screen.getByLabelText('Page number') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '99' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onPageChange).toHaveBeenCalledWith(6);
    expect(input.value).toBe('6');
  });
});
