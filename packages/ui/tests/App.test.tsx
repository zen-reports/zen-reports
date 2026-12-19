import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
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

/**
 * Builds a minimal report payload whose project name shows up in the dashboard header.
 *
 * @param projectName - Value rendered as the report's project name.
 * @returns A report object suitable for stubbing API responses.
 */
function makeReport(projectName: string): ReportData {
  return {
    testRun: {
      projectName,
      summary: {
        startTime: '2026-01-01T10:00:00.000Z',
        total: 1,
        passed: 1,
        failed: 0,
        durationMs: 100,
        passRate: 100,
      },
      suites: [],
    },
  } as unknown as ReportData;
}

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
    window.history.replaceState({}, '', '/');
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

  /**
   * Stubs fetch so project discovery and scoped history resolve, everything else 404s.
   *
   * @param projectIds - Project ids the `/api/projects` response should report.
   * @returns The fetch mock, so tests can assert on the requested URLs.
   */
  function stubProjectFetch(projectIds: string[]) {
    const fetchMock = vi.fn((input: string) => {
      if (input.includes('/api/projects')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: projectIds.map((projectId) => ({
                projectId,
                projectName: projectId,
                runCount: 1,
              })),
            }),
        });
      }
      if (input.startsWith('./api/runs')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ runs: [] }) });
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  /**
   * Stubs fetch with the shared project-switch scaffold: project discovery, the "alpha" project's
   * run set, per-id run reports, and pending resolvers for other scoped queries. `overrides` is
   * consulted first, so a test can make a specific URL fail or resolve differently.
   *
   * @param overrides - Fetch behavior keyed by exact request URL, checked before the scaffold.
   * @param projectIds - Project ids reported by `/api/projects`.
   * @returns The fetch mock and the pending-resolver map keyed by scoped-query URL.
   */
  function stubProjectSwitchFetch(
    overrides: Record<string, () => Promise<unknown>> = {},
    projectIds = ['alpha', 'beta']
  ) {
    const pending: Record<string, (runs: unknown[]) => void> = {};
    const fetchMock = vi.fn((input: string) => {
      if (overrides[input]) return overrides[input]();
      if (input.includes('/api/projects')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: projectIds.map((projectId) => ({
                projectId,
                projectName: projectId,
                runCount: 1,
              })),
            }),
        });
      }
      if (input === './api/runs?projectId=alpha') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ runs: [{ run_id: 'a1', started_at: '2026-01-01T10:00:00.000Z' }] }),
        });
      }
      if (input.startsWith('./api/runs?')) {
        return new Promise((resolve) => {
          pending[input] = (runs) => resolve({ ok: true, json: () => Promise.resolve({ runs }) });
        });
      }
      if (input.startsWith('./api/runs/')) {
        const runId = decodeURIComponent(input.split('./api/runs/')[1].split('/')[0].split('?')[0]);
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(makeReport(`Report ${runId}`)),
        });
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal('fetch', fetchMock);
    return { fetchMock, pending };
  }

  it('honours a deep-linked projectId by fetching scoped history', async () => {
    window.history.replaceState({}, '', '/?projectId=frontend-e2e');
    const fetchMock = stubProjectFetch(['frontend-e2e']);

    render(<App />);

    expect(await screen.findByText('Zen Reports')).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        './api/runs?projectId=frontend-e2e',
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
    });
  });

  it('drops a deep-linked projectId that no longer has runs', async () => {
    window.history.replaceState({}, '', '/?projectId=ghost-project');
    stubProjectFetch(['frontend-e2e']);

    render(<App />);

    expect(await screen.findByText('Zen Reports')).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(new URLSearchParams(window.location.search).get('projectId')).toBe('frontend-e2e');
    });
  });

  it('switches to the latest run and drops runId when the project changes', async () => {
    window.history.replaceState({}, '', '/?projectId=alpha&runId=old-run');

    const runs = [
      { run_id: 'run-1', run_name: 'Run 1', started_at: '2026-01-01T10:00:00.000Z' },
      { run_id: 'run-2', run_name: 'Run 2', started_at: '2026-01-02T10:00:00.000Z' },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string) => {
        if (input.includes('/api/projects')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                data: [
                  { projectId: 'alpha', projectName: 'Alpha', runCount: 2 },
                  { projectId: 'beta', projectName: 'Beta', runCount: 1 },
                ],
              }),
          });
        }
        if (input.startsWith('./api/runs?')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ runs }) });
        }
        if (input.startsWith('./api/runs/')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockReportData) });
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
      })
    );

    render(<App />);

    expect(await screen.findByText('Zen Reports')).toBeInTheDocument();
    // '/' opens the full run switcher, which is where the project filter lives.
    fireEvent.keyDown(window, { key: '/' });
    fireEvent.click(await screen.findByRole('button', { name: 'Filter runs by project' }));
    await act(async () => {
      fireEvent.click(await screen.findByRole('option', { name: /Beta/i }));
    });

    await vi.waitFor(() => {
      const params = new URLSearchParams(window.location.search);
      expect(params.get('projectId')).toBe('beta');
      expect(params.get('runId')).toBeNull();
    });
  });

  it('loads the latest run of a deep-linked project instead of the unscoped report.json', async () => {
    window.history.replaceState({}, '', '/?projectId=beta');

    const fetchMock = vi.fn((input: string) => {
      if (input.includes('/api/projects')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: [{ projectId: 'beta', projectName: 'Beta', runCount: 1 }],
            }),
        });
      }
      if (input === './api/runs?projectId=beta') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ runs: [{ run_id: 'b1', started_at: '2026-01-02T10:00:00.000Z' }] }),
        });
      }
      if (input === './report.json') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(makeReport('Unscoped Project')),
        });
      }
      if (input.startsWith('./api/runs/')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(makeReport('Scoped Project')),
        });
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    // The scoped run wins; ./report.json belongs to no project and must not be shown.
    expect(await screen.findByText('Scoped Project')).toBeInTheDocument();
    expect(screen.queryByText('Unscoped Project')).not.toBeInTheDocument();
    // Deterministic guard: the unscoped snapshot must not be fetched at all.
    expect(fetchMock).not.toHaveBeenCalledWith('./report.json');
  });

  it('discards a stale project response when a newer selection lands first', async () => {
    window.history.replaceState({}, '', '/?projectId=alpha');

    const { fetchMock, pending } = stubProjectSwitchFetch({}, ['alpha', 'beta', 'gamma']);

    render(<App />);
    expect(await screen.findByText('Zen Reports')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '/' });
    fireEvent.click(await screen.findByRole('button', { name: 'Filter runs by project' }));
    fireEvent.click(await screen.findByRole('option', { name: /Beta/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Filter runs by project' }));
    fireEvent.click(await screen.findByRole('option', { name: /Gamma/i }));

    // Gamma resolves first; the slower beta response arrives last and must be discarded.
    await act(async () => {
      pending['./api/runs?projectId=gamma']([
        { run_id: 'g1', started_at: '2026-01-03T10:00:00.000Z' },
      ]);
      pending['./api/runs?projectId=beta']([
        { run_id: 'b1', started_at: '2026-01-01T10:00:00.000Z' },
      ]);
    });

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('./api/runs/g1', expect.anything());
    });
    expect(fetchMock).not.toHaveBeenCalledWith('./api/runs/b1', expect.anything());
  });

  it('shows a project-switch overlay while the scoped load is pending', async () => {
    window.history.replaceState({}, '', '/?projectId=alpha');

    const { fetchMock, pending } = stubProjectSwitchFetch();

    render(<App />);
    expect(await screen.findByText('Zen Reports')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '/' });
    fireEvent.click(await screen.findByRole('button', { name: 'Filter runs by project' }));
    fireEvent.click(await screen.findByRole('option', { name: /Beta/i }));

    // The overlay only appears after the anti-flicker delay while the load is still pending.
    expect(await screen.findByText('Switching project…')).toBeInTheDocument();

    await act(async () => {
      pending['./api/runs?projectId=beta']([
        { run_id: 'b1', started_at: '2026-01-02T10:00:00.000Z' },
      ]);
    });

    await vi.waitFor(() => {
      expect(screen.queryByText('Switching project…')).not.toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith('./api/runs/b1', expect.anything());
  });

  it('reverts the project filter and toasts when a switch fails', async () => {
    window.history.replaceState({}, '', '/?projectId=alpha');

    stubProjectSwitchFetch({
      './api/runs?projectId=beta': () =>
        Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }),
    });

    render(<App />);
    expect(await screen.findByText('Zen Reports')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '/' });
    fireEvent.click(await screen.findByRole('button', { name: 'Filter runs by project' }));
    await act(async () => {
      fireEvent.click(await screen.findByRole('option', { name: /Beta/i }));
    });

    // The failed switch must not leave the URL pointing at a project whose data is not shown.
    await vi.waitFor(() => {
      expect(new URLSearchParams(window.location.search).get('projectId')).toBe('alpha');
    });
    expect(await screen.findByText('Failed to Switch Project')).toBeInTheDocument();
  });

  it('omits local-report fallback copy and server-mode notices when no report data exists', async () => {
    window.history.replaceState({}, '', '/');

    vi.stubGlobal(
      'fetch',
      vi.fn((input: string) => {
        if (input === './report/report.json') {
          return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
        }
        if (input === './history.json') {
          return Promise.resolve({
            ok: false,
            status: 403,
            json: () => Promise.resolve({ error: 'Access denied for project' }),
          });
        }
        if (input === './api/projects') {
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
      })
    );

    render(<App />);

    expect(await screen.findByText('No report data')).toBeInTheDocument();
    expect(screen.queryByText(/report\/report\.json/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Showing the latest run from the local report\./i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/require server mode/i)).not.toBeInTheDocument();
  });
});
