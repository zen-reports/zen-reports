/**
 * Shared busy indicator for the dashboard: an animated spinner and the dimmed overlay shown while
 * content loads or the project switches.
 */

/**
 * Renders the shared animated loading spinner shown while the dashboard is loading content.
 *
 * @returns The spinner element.
 */
function Spinner() {
  return (
    <div className="mx-auto mb-4 size-8 animate-spin rounded-full border-4 border-surface-200 border-t-accent-blue"></div>
  );
}

/**
 * Renders the dimmed busy overlay used while reports load or the project switches: a translucent
 * canvas wash with a centered spinner and a status message.
 *
 * @param message - Status text shown beneath the spinner.
 * @returns The overlay element.
 */
export function SwitchOverlay({ message }: { message: string }) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-canvas/70">
      <div className="text-center" role="status" aria-live="polite">
        <Spinner />
        <p className="text-sm font-medium text-text-body-mid">{message}</p>
      </div>
    </div>
  );
}
