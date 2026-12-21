import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryData, ReportData } from '@zen-reports/zen-core/browser';
import { useDashboardData, type DashboardFeedback } from '@/hooks/useDashboardData';

/**
 * Builds a minimal valid ReportData payload for hook tests.
 *
 * @param name - Test run name.
 * @param startTime - ISO start timestamp used for effectiveRunId matching.
 * @returns Minimal ReportData fixture.
 */
function makeReport(name: string, startTime = '2026-01-01T00:00:00.000Z'): ReportData {
  return {
    testRun: {
      testRunName: name,
      summary: {
        startTime,
        duration: 1000,
        total: 1,
        passed: 1,
        failed: 0,
        skipped: 0,
        flaky: 0,
        timedOut: 0,
        interrupted: 0,
      },
      suites: [],
    },
  } as unknown as ReportData;
}

/**
 * Builds a minimal HistoryData payload with the given runs.
 *
 * @param runs - Array of run summaries.
 * @returns Minimal HistoryData fixture.
 */
function makeHistory(
  runs: Array<{ run_id: string; run_name: string; started_at: string }>
): HistoryData {
  return {
    runs: runs.map((r) => ({
      ...r,
      duration_ms: 1000,
      passed: 1,
      failed: 0,
      skipped: 0,
      flaky: 0,
      total: 1,
    })),
    flaky: [],
    slowest: [],
    regressions: [],
    project_trends: [],
  } as unknown as HistoryData;
}

describe('useDashboardData', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('loads report and history on mount and exposes effectiveRunId matched by startTime', async () => {
    const report = makeReport('Run Two', '2026-01-02T00:00:00.000Z');
    const history = makeHistory([
      { run_id: 'r1', run_name: 'Run One', started_at: '2026-01-01T00:00:00.000Z' },
      { run_id: 'r2', run_name: 'Run Two', started_at: '2026-01-02T00:00:00.000Z' },
    ]);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('./report.json')) return new Response(JSON.stringify(report));
      if (url.includes('./history.json')) return new Response(JSON.stringify(history));
      if (url.includes('./api/projects')) return new Response(JSON.stringify({ data: [] }));
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const notify = vi.fn<(feedback: DashboardFeedback) => void>();
    const onReportLoaded = vi.fn<(data: ReportData) => void>();

    const { result } = renderHook(() => useDashboardData({ notify, onReportLoaded }));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.reportData?.testRun?.testRunName).toBe('Run Two');
    expect(result.current.effectiveRunId).toBe('r2');
    expect(onReportLoaded).toHaveBeenCalledWith(report);
  });

  it('returns null effectiveRunId when the displayed report startTime is missing from history', async () => {
    const report = makeReport('Unrecorded Run', '2026-01-09T00:00:00.000Z');
    const history = makeHistory([
      { run_id: 'r1', run_name: 'Run One', started_at: '2026-01-01T00:00:00.000Z' },
    ]);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('./report.json')) return new Response(JSON.stringify(report));
      if (url.includes('./history.json')) return new Response(JSON.stringify(history));
      if (url.includes('./api/projects')) return new Response(JSON.stringify({ data: [] }));
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const { result } = renderHook(() =>
      useDashboardData({ notify: vi.fn(), onReportLoaded: vi.fn() })
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.effectiveRunId).toBeNull();
  });

  it('handles 403 history responses by setting historyError and allowing dismiss', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('./report.json')) {
        return new Response(JSON.stringify(makeReport('Latest')));
      }
      if (url.includes('./history.json')) {
        return new Response(JSON.stringify({ error: 'Forbidden project scope' }), { status: 403 });
      }
      if (url.includes('./api/projects')) return new Response(JSON.stringify({ data: [] }));
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const { result } = renderHook(() =>
      useDashboardData({ notify: vi.fn(), onReportLoaded: vi.fn() })
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.historyData).toBeNull();
    expect(result.current.projects).toEqual([]);
    expect(result.current.historyError).toBe('Forbidden project scope');

    act(() => {
      result.current.dismissHistoryError();
    });
    expect(result.current.historyError).toBeNull();
  });

  it('sets loadError and notifies when switching to a run fails with HTTP error', async () => {
    const history = makeHistory([
      { run_id: 'r1', run_name: 'Run One', started_at: '2026-01-01T00:00:00.000Z' },
      { run_id: 'r2', run_name: 'Run Two', started_at: '2026-01-02T00:00:00.000Z' },
    ]);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('./report.json')) {
        return new Response(JSON.stringify(makeReport('Run Two', '2026-01-02T00:00:00.000Z')));
      }
      if (url.includes('./history.json')) return new Response(JSON.stringify(history));
      if (url.includes('./api/projects')) return new Response(JSON.stringify({ data: [] }));
      if (url.includes('./api/runs/r1')) {
        return new Response(JSON.stringify({ error: 'Run missing' }), { status: 404 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const notify = vi.fn<(feedback: DashboardFeedback) => void>();
    const { result } = renderHook(() => useDashboardData({ notify, onReportLoaded: vi.fn() }));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => {
      result.current.handleSelectRun('r1');
    });

    await waitFor(() => expect(result.current.loadError?.runId).toBe('r1'));
    expect(window.location.search).toContain('runId=r1');
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', title: 'Failed to Switch Run' })
    );
  });

  it('does not re-run the mount load effect when inline callbacks change identity', async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('./report.json')) return new Response(JSON.stringify(makeReport('R1')));
      if (url.includes('./history.json')) return new Response(JSON.stringify(makeHistory([])));
      if (url.includes('./api/projects')) return new Response(JSON.stringify({ data: [] }));
      return new Response('not found', { status: 404 });
    });
    globalThis.fetch = fetchSpy as typeof fetch;

    const { rerender, result } = renderHook(
      ({ tick }) =>
        useDashboardData({
          notify: () => {
            void tick;
          },
          onReportLoaded: () => {
            void tick;
          },
        }),
      { initialProps: { tick: 0 } }
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const callsAfterMount = fetchSpy.mock.calls.length;

    rerender({ tick: 1 });
    rerender({ tick: 2 });

    expect(fetchSpy.mock.calls.length).toBe(callsAfterMount);
  });

  it('responds to popstate navigation by restoring the project and loading the latest run', async () => {
    const report = makeReport('Latest Run', '2026-01-02T00:00:00.000Z');
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('./report.json')) return new Response(JSON.stringify(report));
      if (url.includes('./history.json')) return new Response(JSON.stringify(makeHistory([])));
      if (url.includes('./api/projects')) return new Response(JSON.stringify({ data: [] }));
      return new Response('not found', { status: 404 });
    });
    globalThis.fetch = fetchSpy as typeof fetch;

    const { result } = renderHook(() =>
      useDashboardData({ notify: vi.fn(), onReportLoaded: vi.fn() })
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const callsBefore = fetchSpy.mock.calls.filter((c) =>
      String(c[0]).includes('./report.json')
    ).length;

    act(() => {
      window.history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    await waitFor(() => {
      const callsAfter = fetchSpy.mock.calls.filter((c) =>
        String(c[0]).includes('./report.json')
      ).length;
      expect(callsAfter).toBe(callsBefore + 1);
    });
  });

  it('reverts selectedProjectId, updates URL, and skips redundant reload when a project switch fails', async () => {
    window.history.replaceState({}, '', '/?projectId=proj-a');
    const projAHistory = makeHistory([
      { run_id: 'a1', run_name: 'A1', started_at: '2026-01-01T00:00:00.000Z' },
    ]);
    const projAReport = makeReport('A1', '2026-01-01T00:00:00.000Z');

    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('./api/runs?projectId=proj-a')) {
        return new Response(JSON.stringify(projAHistory));
      }
      if (url.includes('./api/runs/a1')) {
        return new Response(JSON.stringify(projAReport));
      }
      if (url.includes('./api/runs?projectId=proj-b')) {
        return new Response('server error', { status: 500 });
      }
      if (url.includes('./api/projects')) {
        return new Response(
          JSON.stringify({
            data: [
              { projectId: 'proj-a', runCount: 1 },
              { projectId: 'proj-b', runCount: 1 },
            ],
          })
        );
      }
      return new Response('not found', { status: 404 });
    });
    globalThis.fetch = fetchSpy as typeof fetch;

    const notify = vi.fn<(feedback: DashboardFeedback) => void>();
    const { result } = renderHook(() => useDashboardData({ notify, onReportLoaded: vi.fn() }));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.selectedProjectId).toBe('proj-a');

    const projACallsBefore = fetchSpy.mock.calls.filter((c) =>
      String(c[0]).includes('./api/runs?projectId=proj-a')
    ).length;

    act(() => {
      result.current.handleSelectProject('proj-b');
    });

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'error', title: 'Failed to Switch Project' })
      )
    );
    await waitFor(() => expect(result.current.selectedProjectId).toBe('proj-a'));
    expect(window.location.search).toContain('projectId=proj-a');

    const projACallsAfter = fetchSpy.mock.calls.filter((c) =>
      String(c[0]).includes('./api/runs?projectId=proj-a')
    ).length;
    expect(projACallsAfter).toBe(projACallsBefore);
  });

  it('aborts the superseded project load and discards its stale response', async () => {
    window.history.replaceState({}, '', '/?projectId=proj-a');
    let slowSignal: AbortSignal | undefined;
    let resolveSlow: ((value: Response) => void) | undefined;

    const projAHistory = makeHistory([
      { run_id: 'a1', run_name: 'A1', started_at: '2026-01-01T00:00:00.000Z' },
    ]);
    const projBHistory = makeHistory([
      { run_id: 'b1', run_name: 'B1', started_at: '2026-01-02T00:00:00.000Z' },
    ]);
    const projCHistory = makeHistory([
      { run_id: 'c1', run_name: 'C1', started_at: '2026-01-03T00:00:00.000Z' },
    ]);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('./api/runs?projectId=proj-a')) {
        return new Response(JSON.stringify(projAHistory));
      }
      if (url.includes('./api/runs/a1')) {
        return new Response(JSON.stringify(makeReport('A1', '2026-01-01T00:00:00.000Z')));
      }
      if (url.includes('./api/runs?projectId=proj-b')) {
        slowSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve) => {
          resolveSlow = resolve;
        });
      }
      if (url.includes('./api/runs?projectId=proj-c')) {
        return new Response(JSON.stringify(projCHistory));
      }
      if (url.includes('./api/runs/c1')) {
        return new Response(JSON.stringify(makeReport('C1', '2026-01-03T00:00:00.000Z')));
      }
      if (url.includes('./api/projects')) {
        return new Response(
          JSON.stringify({
            data: [
              { projectId: 'proj-a', runCount: 1 },
              { projectId: 'proj-b', runCount: 1 },
              { projectId: 'proj-c', runCount: 1 },
            ],
          })
        );
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const { result } = renderHook(() =>
      useDashboardData({ notify: vi.fn(), onReportLoaded: vi.fn() })
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => {
      result.current.handleSelectProject('proj-b');
    });
    await waitFor(() => expect(slowSignal).toBeDefined());

    act(() => {
      result.current.handleSelectProject('proj-c');
    });
    await waitFor(() => expect(result.current.reportData?.testRun?.testRunName).toBe('C1'));
    expect(slowSignal?.aborted).toBe(true);

    // Resolving the stale response afterwards must not overwrite proj-c's data.
    await act(async () => {
      resolveSlow?.(new Response(JSON.stringify(projBHistory)));
    });
    expect(result.current.reportData?.testRun?.testRunName).toBe('C1');
    expect(result.current.selectedProjectId).toBe('proj-c');
  });
});
