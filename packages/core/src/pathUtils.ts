/**
 * Checks whether `target` is equal to `root` or strictly inside `root`,
 * handling filesystem roots (`/` or `C:\`) without doubling separators.
 *
 * @param target - Normalized or realpath-resolved target path.
 * @param root - Normalized or realpath-resolved root path.
 * @param sep - Platform path separator.
 * @returns True if `target` is contained within `root`.
 */
export function isPathContained(target: string, root: string, sep: string): boolean {
  if (target === root) return true;
  const prefix = root.endsWith(sep) ? root : root + sep;
  return target.startsWith(prefix);
}
