import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { VisualDiffViewer } from '../src/components/visual-regression/VisualDiffViewer';

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

const mockPair = {
  actualUrl: 'data:image/png;base64,actual',
  expectedUrl: 'data:image/png;base64,expected',
  diffUrl: 'data:image/png;base64,diff',
  name: 'login-screen.png',
};

describe('VisualDiffViewer', () => {
  it('renders in slider mode by default and switches modes via keyboard shortcuts', () => {
    const onClose = vi.fn();
    render(<VisualDiffViewer pair={mockPair} onClose={onClose} />);

    expect(screen.getByText(/Slider/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '2' });
    expect(screen.getByText('Expected / Baseline')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '3' });
    expect(screen.getByText(/Diff Overlay/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '4' });
    expect(screen.getByText(/Onion Skin/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
