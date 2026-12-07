import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestCase } from '@zen-reports/zen-core';

import TestCaseDetail from '../src/components/shared/TestCaseDetail';

const mockTestCase: TestCase = {
  title: 'completes checkout flow',
  parent: 'Checkout',
  fileName: 'checkout.spec.ts',
  project: 'chromium',
  status: 'failed',
  duration: 4200,
  tags: ['@checkout'],
  annotations: [{ type: 'issue', description: 'ZEN-123', location: null }],
  steps: [
    {
      title: 'Navigate to /cart',
      duration: 500,
      status: 'passed',
      annotations: [],
      attachments: [],
      error: null,
    },
    {
      title: 'Click Pay Now',
      duration: 1200,
      status: 'failed',
      annotations: [],
      attachments: [],
      error: {
        name: 'Error',
        message: 'Button disabled',
        stack: 'Error: Button disabled',
        location: { file: 'checkout.spec.ts', line: 42, column: 5 },
        snippet: '',
        cause: null,
      },
    },
  ],
  errors: [
    {
      name: 'Error',
      message: 'Expected status 200 but received 500',
      stack: 'Error: Expected status 200 but received 500\n    at checkout.spec.ts:45:10',
      location: { file: 'checkout.spec.ts', line: 45, column: 10 },
      snippet: 'expect(res.status).toBe(200)',
      cause: null,
    },
  ],
  attachments: [
    {
      name: 'screenshot',
      contentType: 'image/png',
      path: 'data:image/png;base64,iVBORw0KGgo=',
    },
    {
      name: 'trace-log',
      contentType: 'text/plain',
      path: null,
      body: 'GET /api/checkout 500',
    },
  ],
  stdout: ['Starting checkout test'],
  stderr: ['Server returned 500'],
};

describe('TestCaseDetail', () => {
  it('renders annotations and execution steps', () => {
    render(<TestCaseDetail testCase={mockTestCase} />);

    expect(screen.getByText('ZEN-123')).toBeInTheDocument();
    expect(screen.getByText('Navigate to /cart')).toBeInTheDocument();
    expect(screen.getByText('Click Pay Now')).toBeInTheDocument();
  });

  it('filters steps by search term', () => {
    render(<TestCaseDetail testCase={mockTestCase} />);

    const searchInput = screen.getByPlaceholderText(/Filter steps/i);
    fireEvent.change(searchInput, { target: { value: 'cart' } });

    expect(screen.getByText('Navigate to /cart')).toBeInTheDocument();
    expect(screen.queryByText('Click Pay Now')).not.toBeInTheDocument();
  });
});
