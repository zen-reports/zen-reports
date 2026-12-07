import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TestError } from '@zen-reports/zen-core';

import { TestErrorAlert } from '../src/components/shared/test-case-detail/TestErrorAlert';

const mockError: TestError = {
  name: 'AssertionError',
  message: 'Expected: 200\nReceived: 500',
  stack: 'AssertionError: Expected 200\n    at api.spec.ts:10:5',
  location: { file: 'api.spec.ts', line: 10, column: 5 },
  snippet: 'expect(res.status).toBe(200)',
  cause: null,
};

describe('TestErrorAlert', () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn(() => Promise.resolve()),
      },
    });
  });

  it('renders error message, stack, and copies error on button click', () => {
    render(<TestErrorAlert error={mockError} status="failed" />);

    expect(screen.getByText('Stack Trace:')).toBeInTheDocument();
    expect(screen.getByText('Code Snippet:')).toBeInTheDocument();

    const copyBtn = screen.getByRole('button', { name: /Copy/i });
    fireEvent.click(copyBtn);
    expect(navigator.clipboard.writeText).toHaveBeenCalled();
  });
});
