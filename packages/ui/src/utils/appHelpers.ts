import type { HistoryRun } from '@zen-reports/zen-core/browser';

/** Anti-flicker delay: the busy overlay only appears if a load is still pending after this. */
export const SWITCH_OVERLAY_DELAY_MS = 200;

/** Tailwind's `lg` breakpoint — viewports narrower than this start with the sidebar collapsed. */
export const LG_BREAKPOINT = 1024;

/**
 * Formats an HTTP error response when loading a specific historical run into a user-friendly message.
 *
 * @param resp - Failed HTTP fetch response.
 * @param runId - Identifier of the requested run.
 * @returns Human-readable error message.
 */
export async function formatRunFetchError(resp: Response, runId: string): Promise<string> {
  if (resp.status === 404) {
    return `Execution run "${runId}" not found in history.`;
  }
  const errBody = (await resp.json().catch(() => null)) as { error?: string } | null;
  if (resp.status === 403) {
    return (
      errBody?.error ||
      `Access denied (403): Run "${runId}" belongs to a different project than the configured API key.`
    );
  }
  if (resp.status === 400) {
    return errBody?.error || `Invalid request (400) for run "${runId}".`;
  }
  return `Server returned status ${resp.status} for run ${runId}`;
}

/**
 * Reads the dashboard's project and run filters from the address bar.
 *
 * Offline single-file reports have no API to scope by, so both filters read as empty there.
 *
 * @returns The `projectId` and `runId` query parameters, or empty strings when absent.
 */
export function readUrlFilters(): { projectId: string; runId: string } {
  if (typeof window === 'undefined' || window.location.protocol === 'file:') {
    return { projectId: '', runId: '' };
  }
  const params = new URLSearchParams(window.location.search);
  return { projectId: params.get('projectId') ?? '', runId: params.get('runId') ?? '' };
}

/**
 * Picks the newest run from a history dataset without relying on the array's ordering.
 *
 * @param runs - History runs in whatever order the API returned them.
 * @returns The run with the latest `started_at`, or undefined when the dataset is empty.
 */
export function pickLatestRun(runs: HistoryRun[] | undefined): HistoryRun | undefined {
  if (!runs || runs.length === 0) return undefined;
  return runs.reduce((newest, run) =>
    String(run.started_at ?? '') > String(newest.started_at ?? '') ? run : newest
  );
}

/**
 * Decides the initial sidebar state: start collapsed when the viewport is
 * narrower than the lg breakpoint so small screens get full content width.
 *
 * @returns True when the sidebar should start collapsed.
 */
export function shouldStartCollapsed(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < LG_BREAKPOINT;
}
