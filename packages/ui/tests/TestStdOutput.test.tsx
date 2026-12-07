import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TestStdOutput } from '../src/components/shared/test-case-detail/TestStdOutput';

describe('TestStdOutput', () => {
  it('renders nothing when both stdout and stderr are empty', () => {
    const { container } = render(<TestStdOutput stdout={[]} stderr={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders stdout and stderr and triggers preview callback', () => {
    const onOpenPreview = vi.fn();
    render(
      <TestStdOutput
        stdout={['hello stdout']}
        stderr={['hello stderr']}
        previewItems={[
          { id: 'stdout', type: 'text', title: 'stdout' },
          { id: 'stderr', type: 'text', title: 'stderr' },
        ]}
        onOpenPreview={onOpenPreview}
      />
    );

    expect(screen.getByText('hello stdout')).toBeInTheDocument();
    expect(screen.getByText('hello stderr')).toBeInTheDocument();

    const buttons = screen.getAllByRole('button');
    fireEvent.click(buttons[0]);
    expect(onOpenPreview).toHaveBeenCalledWith(0);
  });
});
