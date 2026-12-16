/**
 * Formats a Zen Reports lifecycle message with its severity prefix, colored
 * only when stderr is a TTY so piped output stays plain.
 *
 * @param level - Severity of the message: 'warning' renders the yellow
 * "[Zen Reports Warning]" prefix, 'error' renders the red "[Zen Reports Error]" prefix.
 * @param message - Message body appended after the prefix.
 * @returns The fully formatted message line.
 */
export function formatZenMessage(level: 'warning' | 'error', message: string): string {
  const label = level === 'error' ? 'Error' : 'Warning';
  const prefix = `[Zen Reports ${label}]`;
  const isTTY = typeof process !== 'undefined' && Boolean(process.stderr?.isTTY);
  if (!isTTY) return `${prefix} ${message}`;
  const color = level === 'error' ? '\x1b[31m' : '\x1b[33m';
  return `${color}${prefix}\x1b[0m ${message}`;
}
