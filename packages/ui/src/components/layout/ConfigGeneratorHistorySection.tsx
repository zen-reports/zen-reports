import InfoTooltip from '../shared/InfoTooltip';
import DropdownSelect from '../shared/DropdownSelect';
import type { DropdownSelectOption } from '../shared/DropdownSelect';
import {
  ModifiedDot,
  REMOTE_ENV,
  REMOTE_TIMEOUT_DEFAULT_MS,
  REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS,
  REMOTE_MAX_ATTACHMENT_DEFAULT_MIB,
} from './configGeneratorHelpers';
import type { ConfigState } from './configGeneratorHelpers';

/** History recording mode supported by the config generator. */
export type HistoryMode = 'auto' | 'enabled' | 'disabled' | 'remote';

// History recording mode dropdown options
const HISTORY_MODE_OPTIONS: DropdownSelectOption<HistoryMode>[] = [
  { value: 'auto', label: 'Local SQLite (default)' },
  { value: 'enabled', label: 'Local SQLite (customizable)' },
  { value: 'disabled', label: 'Disabled (Single-run only)' },
  { value: 'remote', label: 'Remote Zen Server / Team Hosting' },
];

/** Props for the History configuration section of the Config Generator modal. */
export interface ConfigGeneratorHistorySectionProps {
  historyMode: HistoryMode;
  setHistoryMode: (mode: HistoryMode) => void;
  isHistoryModeChanged: boolean;
  projectId: string;
  setProjectId: (value: string) => void;
  runId: string;
  setRunId: (value: string) => void;
  fallbackToLocal: boolean;
  setFallbackToLocal: (value: boolean) => void;
  timeoutMs: string;
  setTimeoutMs: (value: string) => void;
  uploadTimeoutMs: string;
  setUploadTimeoutMs: (value: string) => void;
  maxAttachmentSizeMib: string;
  setMaxAttachmentSizeMib: (value: string) => void;
  dbFilename: string;
  setDbFilename: (value: string) => void;
  windowSize: string;
  setWindowSize: (value: string) => void;
  maxRuns: string;
  setMaxRuns: (value: string) => void;
  isHistoryDetailsOpen: boolean;
  setIsHistoryDetailsOpen: (open: boolean) => void;
  initialConfig: ConfigState;
}

/**
 * Renders the History configuration section inside the Config Generator modal, including
 * recording mode selection, remote connection fields with environment-variable guidance for
 * credentials, and a collapsible accordion titled "Connection & Uploads" for remote mode or
 * "Project & Storage Settings" for local SQLite mode.
 *
 * @param props - History field values, change setters, and baseline config for modified indicators.
 * @returns The rendered History configuration section.
 */
export function ConfigGeneratorHistorySection({
  historyMode,
  setHistoryMode,
  isHistoryModeChanged,
  projectId,
  setProjectId,
  runId,
  setRunId,
  fallbackToLocal,
  setFallbackToLocal,
  timeoutMs,
  setTimeoutMs,
  uploadTimeoutMs,
  setUploadTimeoutMs,
  maxAttachmentSizeMib,
  setMaxAttachmentSizeMib,
  dbFilename,
  setDbFilename,
  windowSize,
  setWindowSize,
  maxRuns,
  setMaxRuns,
  isHistoryDetailsOpen,
  setIsHistoryDetailsOpen,
  initialConfig,
}: ConfigGeneratorHistorySectionProps) {
  return (
    <div className="space-y-2 rounded-lg border border-border-default/80 bg-surface-50/50 p-2.5 dark:bg-surface-100/40">
      <h4 className="text-[10px] font-bold tracking-wider text-text-ink uppercase dark:text-text-on-primary">
        History
      </h4>

      {/* History Mode */}
      <div>
        <label className="mb-1 flex items-center gap-1.5 font-medium text-text-ink dark:text-text-on-primary">
          <span>History Recording Mode</span>
          {isHistoryModeChanged && <ModifiedDot />}
        </label>
        <DropdownSelect
          value={historyMode}
          onChange={(nextMode) => {
            setHistoryMode(nextMode);
            if (nextMode === 'remote') {
              setIsHistoryDetailsOpen(false);
              if (!timeoutMs) setTimeoutMs(String(REMOTE_TIMEOUT_DEFAULT_MS));
              if (!uploadTimeoutMs) setUploadTimeoutMs(String(REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS));
              if (!maxAttachmentSizeMib)
                setMaxAttachmentSizeMib(String(REMOTE_MAX_ATTACHMENT_DEFAULT_MIB));
            } else if (nextMode !== 'disabled') {
              if (nextMode === 'enabled') setIsHistoryDetailsOpen(true);
              if (!dbFilename) setDbFilename('history.db');
              if (!windowSize) setWindowSize('50');
              if (!maxRuns) setMaxRuns('1000');
            }
          }}
          options={HISTORY_MODE_OPTIONS}
          isChanged={isHistoryModeChanged}
          ariaLabel="History recording mode"
          placement="auto"
          menuClassName="min-w-full w-max"
        />
        {(historyMode === 'auto' || historyMode === 'enabled') && (
          <p className="mt-1.5 text-[10px] leading-relaxed text-text-muted">
            Local history is recorded to a SQLite database (history.db). The customizable option
            lets you change the project ID, database filename, run window, and retention limit.
          </p>
        )}
      </div>

      {historyMode === 'remote' && (
        <div className="space-y-2 rounded-md border border-border-default bg-canvas p-2.5">
          {/* Credentials are read from environment variables, never hardcoded in config. */}
          <div className="space-y-0.5 text-[10px] leading-relaxed text-text-muted">
            <p>
              Server URL:&nbsp;<span className="font-mono">process.env.{REMOTE_ENV.serverUrl}</span>
            </p>
            <p>
              API Key:&nbsp;<span className="font-mono">process.env.{REMOTE_ENV.apiKey}</span>
            </p>
          </div>

          {/* Project ID and Run ID */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="cfg-remote-project-id"
                className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary"
              >
                <span>Project ID</span>
                <InfoTooltip
                  text="Must match your API key's project scope — the server rejects ingestion with 403 when they differ. Leave blank to fall back to process.env.ZEN_PROJECT_ID."
                  position="top"
                />
              </label>
              <input
                id="cfg-remote-project-id"
                type="text"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="frontend-e2e"
                className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
              />
              <p className="mt-1 text-[10px] text-text-muted">Hyphenate words; avoid spaces.</p>
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                <span>Run ID (Optional)</span>
                <InfoTooltip
                  text="Unique identifier for deduplication across sharded CI runs. When omitted, Zen Reports falls back to CI environment variables (ZEN_REPORTER_RUN_ID or GITHUB_RUN_ID), then a deterministic ID derived from the run's start time, name, and shard."
                  position="top"
                />
              </label>
              <input
                type="text"
                value={runId}
                onChange={(e) => setRunId(e.target.value)}
                placeholder="e.g. process.env.GITHUB_RUN_ID"
                className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
              />
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-md border border-l-2 border-border-default/70 border-l-accent-blue bg-surface-100/50 px-2.5 py-1.5 dark:bg-surface-100/30">
            <InfoTooltip
              text="Zen Reports connects via HTTP and uploads artifacts via presigned URLs. Database (DATABASE_URL) and object storage (S3/GCS/Azure) are configured on your Zen Server instance, not in Zen Reports."
              position="top"
              isFirst
              className="mt-px"
            />
            <p className="text-[10px] leading-relaxed text-text-body-mid">
              <span className="font-medium text-text-ink dark:text-text-on-primary">
                Server-Side DB & Storage
              </span>
              {' — configured on your Zen Server instance, not in Zen Reports.'}
            </p>
          </div>
        </div>
      )}

      {/* Connection & Uploads (remote) / Project & Storage Settings (local) accordion */}
      {(historyMode === 'remote' || historyMode === 'enabled') && (
        <div className="rounded-md border border-border-default/70 bg-canvas/60">
          <button
            type="button"
            aria-expanded={isHistoryDetailsOpen}
            aria-controls={isHistoryDetailsOpen ? 'cfg-history-details-panel' : undefined}
            onClick={() => setIsHistoryDetailsOpen(!isHistoryDetailsOpen)}
            className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-left font-medium text-text-ink transition-colors hover:bg-surface-100/50 dark:text-text-on-primary dark:hover:bg-surface-100/20"
          >
            <span className="flex items-center gap-1.5 text-[11px]">
              <span>
                {historyMode === 'remote' ? 'Connection & Uploads' : 'Project & Storage Settings'}
              </span>
              {(historyMode === 'remote'
                ? timeoutMs !== initialConfig.timeoutMs ||
                  uploadTimeoutMs !== initialConfig.uploadTimeoutMs ||
                  maxAttachmentSizeMib !== initialConfig.maxAttachmentSizeMib ||
                  fallbackToLocal !== initialConfig.fallbackToLocal
                : projectId !== initialConfig.projectId ||
                  dbFilename !== initialConfig.dbFilename ||
                  windowSize !== initialConfig.windowSize ||
                  maxRuns !== initialConfig.maxRuns) && <ModifiedDot />}
            </span>
            <svg
              aria-hidden="true"
              className={`size-3.5 text-text-muted transition-transform duration-200 ${
                isHistoryDetailsOpen ? 'rotate-180' : ''
              }`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {isHistoryDetailsOpen && (
            <div
              id="cfg-history-details-panel"
              className="space-y-2 border-t border-border-default/70 bg-surface-50/30 p-2.5 pt-1.5 dark:bg-surface-100/20"
            >
              {historyMode === 'remote' ? (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                        <span>Request Timeout (ms)</span>
                        {timeoutMs === String(REMOTE_TIMEOUT_DEFAULT_MS) && (
                          <span className="text-[10px] font-normal text-text-muted">
                            (Using default)
                          </span>
                        )}
                      </label>
                      <input
                        type="number"
                        min="1000"
                        step="500"
                        value={timeoutMs}
                        onChange={(e) => setTimeoutMs(e.target.value)}
                        placeholder={String(REMOTE_TIMEOUT_DEFAULT_MS)}
                        className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
                      />
                    </div>
                    <div>
                      <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                        <span>Attachment Upload Timeout (ms)</span>
                        {uploadTimeoutMs === String(REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS) && (
                          <span className="text-[10px] font-normal text-text-muted">
                            (Using default)
                          </span>
                        )}
                      </label>
                      <input
                        type="number"
                        min="1000"
                        step="5000"
                        value={uploadTimeoutMs}
                        onChange={(e) => setUploadTimeoutMs(e.target.value)}
                        placeholder={String(REMOTE_UPLOAD_TIMEOUT_DEFAULT_MS)}
                        className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                      <span>Max Attachment Size (MiB)</span>
                      {maxAttachmentSizeMib === String(REMOTE_MAX_ATTACHMENT_DEFAULT_MIB) && (
                        <span className="text-[10px] font-normal text-text-muted">
                          (Using default)
                        </span>
                      )}
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="10"
                      value={maxAttachmentSizeMib}
                      onChange={(e) => setMaxAttachmentSizeMib(e.target.value)}
                      placeholder="200"
                      className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-0.5 select-none">
                    <input
                      type="checkbox"
                      id="cfg-fallback-to-local"
                      checked={fallbackToLocal}
                      onChange={(e) => setFallbackToLocal(e.target.checked)}
                      className="cursor-pointer rounded border-border-default text-accent-blue focus:ring-accent-blue"
                    />
                    <label
                      htmlFor="cfg-fallback-to-local"
                      className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary"
                    >
                      <span>Fallback to local SQLite if remote unreachable</span>
                      {fallbackToLocal && (
                        <span className="text-[10px] font-normal text-text-muted">
                          (Using default)
                        </span>
                      )}
                    </label>
                    <InfoTooltip
                      text="When true, saves a local SQLite copy in outputDir/history.db if the remote ingestion server is offline or unreachable."
                      position="top"
                      isLast
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="cfg-local-project-id"
                      className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary"
                    >
                      <span>Project ID (Optional)</span>
                      <InfoTooltip
                        text="Groups local history runs and scopes queries to one project. Recommended so renaming the repository or package does not split your history."
                        position="top"
                      />
                    </label>
                    <input
                      id="cfg-local-project-id"
                      type="text"
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      placeholder="frontend-e2e"
                      className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                        <span>Database File</span>
                        {dbFilename === 'history.db' && (
                          <span className="text-[10px] font-normal text-text-muted">
                            (Using default)
                          </span>
                        )}
                      </label>
                      <input
                        type="text"
                        value={dbFilename}
                        onChange={(e) => setDbFilename(e.target.value)}
                        placeholder="history.db"
                        className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
                      />
                    </div>
                    <div>
                      <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                        <span>Report Runs</span>
                        {windowSize === '50' && (
                          <span className="text-[10px] font-normal text-text-muted">
                            (Using default)
                          </span>
                        )}
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={windowSize}
                        onChange={(e) => setWindowSize(e.target.value)}
                        placeholder="50"
                        className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
                      />
                    </div>
                    <div>
                      <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                        <span>Retention Limit</span>
                        {maxRuns === '1000' && (
                          <span className="text-[10px] font-normal text-text-muted">
                            (Using default)
                          </span>
                        )}
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={maxRuns}
                        onChange={(e) => setMaxRuns(e.target.value)}
                        placeholder="1000"
                        className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
