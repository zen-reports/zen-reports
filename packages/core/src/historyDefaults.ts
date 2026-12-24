/** Default remote-history request timeout in milliseconds (ingestion POST and reads). */
export const DEFAULT_REMOTE_TIMEOUT_MS = 10_000;

/** Default bounded timeout for binary attachment uploads: 5 minutes (300_000 ms). */
export const DEFAULT_ATTACHMENT_UPLOAD_TIMEOUT_MS = 300_000;

/** Default maximum attachment upload size in bytes: 200 MiB. */
export const DEFAULT_MAX_ATTACHMENT_SIZE_BYTES = 200 * 1024 * 1024;
