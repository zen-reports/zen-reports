import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReportData } from '@zen-reports/zen-core';

import App from '../src/App';

const mockReportData = {
  summary: {
    total: 2,
    passed: 1,
    failed: 1,
    flaky: 0,
    skipped: 0,
    timedOut: 0,
    interrupted: 0,
    durationMs: 3000,
    passRate: 50,
    startTime: '2026-01-01T10:00:00.000Z',
    endTime: '2026-01-01T10:00:03.000Z',
    workers: 1,
  },
  suites: [
    {
      id: 'suite-1',
      name: 'Smoke',
      file: 'smoke.spec.ts',
      durationMs: 3000,
      cases: [
        {
          id: 'tc-1',
          name: 'passes',
          fullName: 'Smoke > passes',
          file: 'smoke.spec.ts',
          line: 5,
          project: 'chromium',
          status: 'passed',
          durationMs: 1000,
          retries: 0,
          tags: [],
          steps: [],
          annotations: [],
          attachments: [],
        },
        {
          id: 'tc-2',
          name: 'fails',
          fullName: 'Smoke > fails',
          file: 'smoke.spec.ts',
          line: 15,
          project: 'chromium',
          status: 'failed',
          durationMs: 2000,
          retries: 0,
          tags: [],
          steps: [],
          annotations: [],
          attachments: [],
        },
      ],
      subSuites: [],
    },
  ],
  config: {
    reportTitle: 'Zen Test Report',
  },
} as unknown as ReportData;

describe('App', () => {
  beforeEach(() => {
    (window as unknown as Record<string, unknown>).__ZEN_REPORT_DATA__ = mockReportData;
    window.scrollTo = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 404,
          json: () => Promise.resolve({}),
        })
      )
    );
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__ZEN_REPORT_DATA__;
    vi.unstubAllGlobals();
  });

  it('renders App shell with sidebar navigation', async () => {
    render(<App />);

    expect(await screen.findByText('Zen Reports')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Suites/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Failures/i })).toBeInTheDocument();
  });

  it('switches between sidebar tabs and opens shortcuts modal', async () => {
    render(<App />);

    expect(await screen.findByText('Zen Reports')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Files/i }));
    fireEvent.click(screen.getByRole('button', { name: /Projects/i }));
    fireEvent.click(screen.getByRole('button', { name: /Trends/i }));
    fireEvent.click(screen.getByRole('button', { name: /History/i }));
    fireEvent.click(screen.getByRole('button', { name: /Insights/i }));

    fireEvent.keyDown(window, { key: '?' });
    expect((await screen.findAllByText(/Keyboard Shortcuts/i)).length).toBeGreaterThan(0);
  });
});
