import { useEffect, useState } from 'react';

/**
 * Fetches the project Zen config (`zen.config.ts`/`.js` resolved to `./zen-config.json`) so the
 * Config Generator can reflect the active configuration even when no report has been generated
 * yet (no runs, missing outputDir).
 *
 * @returns The parsed Zen config object, or null when unavailable (file:// reports, missing
 *   config file, or a failed fetch — the config fallback is optional).
 */
export function useZenConfig(): Record<string, unknown> | null {
  const [zenConfig, setZenConfig] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || window.location.protocol === 'file:') return;
    let cancelled = false;
    void (async () => {
      try {
        const resp = await fetch('./zen-config.json');
        if (!resp.ok || cancelled) return;
        const cfg = (await resp.json()) as Record<string, unknown>;
        if (!cancelled) setZenConfig(cfg);
      } catch {
        // ignore — config fallback is optional
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return zenConfig;
}
