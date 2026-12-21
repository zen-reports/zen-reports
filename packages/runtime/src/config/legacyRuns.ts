import * as fs from 'fs';
import * as path from 'path';

/**
 * Counts the number of unique runs stored in a legacy per-run JSONL directory.
 *
 * Each `.jsonl` file is scanned for the first parseable line carrying a `run_id`;
 * unique run ids are counted so duplicated files never over-count runs. When no
 * parseable run id is found in any file, the file count is used as a fallback.
 *
 * @param runsDir - Directory containing legacy `.jsonl` run files.
 * @returns Number of unique historical runs (0 when the directory is absent or empty).
 */
export function countLegacyJsonlRuns(runsDir: string): number {
  if (!fs.existsSync(runsDir)) {
    return 0;
  }

  const files = fs.readdirSync(runsDir).filter((f) => f.endsWith('.jsonl'));
  if (files.length === 0) {
    return 0;
  }

  const runIds = new Set<string>();

  for (const file of files) {
    let content: string;
    try {
      content = fs.readFileSync(path.join(runsDir, file), 'utf8');
    } catch {
      continue;
    }

    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && (parsed as { run_id?: unknown }).run_id) {
          runIds.add(String((parsed as { run_id: unknown }).run_id));
          break;
        }
      } catch {
        /* skip corrupted line */
      }
    }
  }

  return runIds.size > 0 ? runIds.size : files.length;
}
