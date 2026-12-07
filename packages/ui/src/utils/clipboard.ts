/**
 * Copies text to the user's clipboard using the async Clipboard API.
 *
 * @param text - Plain text string to copy.
 * @returns Promise resolving to true if copied successfully, false otherwise.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
