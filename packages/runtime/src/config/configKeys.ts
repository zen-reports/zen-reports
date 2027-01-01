/**
 * Recognized configuration keys accepted by `resolveConfig`.
 */
export const KNOWN_CONFIG_KEYS = new Set([
  'outputDir',
  'projectName',
  'testRunName',
  'testEnvironment',
  'singleSummaryFile',
  'minimalReport',
  'theme',
  'darkMode',
  'enableHistory',
  'history',
  'consoleProgress',
  'openAutomatically',
  'systemNotices',
  'errorLog',
  'coverage',
]);

/**
 * Runner-injected keys passed to reporter constructors that should be ignored
 * during unrecognized key validation (e.g. Playwright's `configDir`, `_mode`, `_commandHash`).
 */
export const RUNNER_INTERNAL_KEYS = new Set(['configDir', '_mode', '_commandHash']);

/**
 * Computes Levenshtein edit distance between two strings.
 *
 * @param a - First string.
 * @param b - Second string.
 * @returns Number of single-character edits required to transform a into b.
 */
function levenshteinDistance(a: string, b: string): number {
  const an = a.length;
  const bn = b.length;
  if (an === 0) return bn;
  if (bn === 0) return an;

  const matrix: number[][] = [];
  for (let i = 0; i <= an; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= bn; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= an; i++) {
    for (let j = 1; j <= bn; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  return matrix[an][bn];
}

/**
 * Finds the closest matching configuration key for a misspelled property.
 *
 * @param input - The unrecognized property key.
 * @param candidates - Set or array of allowed property names.
 * @returns Best matching key if edit distance is within reasonable threshold (<= 3), or null.
 */
export function findClosestConfigKey(input: string, candidates: Iterable<string>): string | null {
  const lowerInput = input.toLowerCase();
  let bestMatch: string | null = null;
  let minDistance = Infinity;

  for (const candidate of candidates) {
    const dist = levenshteinDistance(lowerInput, candidate.toLowerCase());
    if (dist < minDistance && dist <= 3) {
      minDistance = dist;
      bestMatch = candidate;
    }
  }

  return bestMatch;
}
