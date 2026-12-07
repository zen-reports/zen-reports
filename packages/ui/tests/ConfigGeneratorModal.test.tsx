import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ConfigGeneratorModal } from '../src/components/layout/ConfigGeneratorModal';

describe('ConfigGeneratorModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<ConfigGeneratorModal isOpen={false} onClose={() => {}} />);

    expect(container.firstChild).toBeNull();
  });

  it('renders config generator modal when open and allows switching runner', () => {
    const onClose = vi.fn();
    render(
      <ConfigGeneratorModal
        isOpen
        onClose={onClose}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    expect(screen.getByText(/Config Generator/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('./zen-report')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Close modal'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('switches config format tabs, updates inputs, and copies config', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /JavaScript \(\.js\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /JSON \(zen\.config\.json\)/i }));

    const outputInput = screen.getByDisplayValue('./zen-report');
    fireEvent.change(outputInput, { target: { value: './custom-report' } });
    expect(outputInput).toHaveValue('./custom-report');

    const copyBtn = screen.getByRole('button', { name: /Copy/i });
    fireEvent.click(copyBtn);
    expect(navigator.clipboard.writeText).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: /Copied/i })).toBeInTheDocument();
  });
});
