import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PageSizeControl } from '../src/components/pagination/PageSizeControl';

describe('PageSizeControl', () => {
  it('renders the label and all default options', () => {
    render(<PageSizeControl id="ps" pageSize={10} onPageSizeChange={vi.fn()} />);

    expect(screen.getByText('Rows per page')).toBeInTheDocument();
    const select = screen.getByLabelText('Rows per page') as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value);
    expect(options).toEqual(['10', '25', '50', '100']);
    expect(select.value).toBe('10');
  });

  it('keeps sizes at or below totalItems plus the first tier above them', () => {
    render(<PageSizeControl id="ps" pageSize={10} onPageSizeChange={vi.fn()} totalItems={30} />);

    const select = screen.getByLabelText('Rows per page') as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value);
    expect(options).toEqual(['10', '25', '50']);
  });

  it('drops redundant tiers when smaller tiers already cover all items', () => {
    render(<PageSizeControl id="ps" pageSize={10} onPageSizeChange={vi.fn()} totalItems={15} />);

    const select = screen.getByLabelText('Rows per page') as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value);
    expect(options).toEqual(['10', '25']);
  });

  it('accepts a custom options list', () => {
    render(
      <PageSizeControl id="ps" pageSize={5} onPageSizeChange={vi.fn()} options={[5, 10, 20]} />
    );

    const select = screen.getByLabelText('Rows per page') as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value);
    expect(options).toEqual(['5', '10', '20']);
  });

  it('calls onPageSizeChange with the parsed number on selection', () => {
    const onPageSizeChange = vi.fn();
    render(<PageSizeControl id="ps" pageSize={10} onPageSizeChange={onPageSizeChange} />);

    const select = screen.getByLabelText('Rows per page') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: '50' } });

    expect(onPageSizeChange).toHaveBeenCalledWith(50);
  });
});
