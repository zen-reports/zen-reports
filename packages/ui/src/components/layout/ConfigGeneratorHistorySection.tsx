import InfoTooltip from '../shared/InfoTooltip';
import { EnvVarField, ModifiedDot, REMOTE_ENV } from './configGeneratorHelpers';
import type { ConfigState } from './configGeneratorHelpers';

/** History recording mode supported by the config generator. */
export type HistoryMode = 'auto' | 'enabled' | 'disabled' | 'remote';

/** Props for the History configuration section of the Config Generator modal. */
export interface ConfigGeneratorHistorySectionProps {
  historyMode: HistoryMode;
  setHistoryMode: (mode: HistoryMode) => void;
  isHistoryModeChanged: boolean;
  runId: string;
  setRunId: (value: string) => void;
  fallbackToLocal: boolean;
  setFallbackToLocal: (value: boolean) => void;
  timeoutMs: string;
  setTimeoutMs: (value: string) => void;
  dbFilename: string;
  setDbFilename: (value: string) => void;
  windowSize: string;
  setWindowSize: (value: string) => void;
  maxRuns: string;
  setMaxRuns: (value: string) => void;
  isAdvancedHistoryOpen: boolean;
  setIsAdvancedHistoryOpen: (open: boolean) => void;
  initialConfig: ConfigState;
}

/**
 * Renders the History configuration section inside the Config Generator modal, including
 * recording mode selection, remote server env-var guidance, and the collapsible advanced
 * settings accordion for both remote and local SQLite/DuckDB modes.
 *
 * @param props - History field values, change setters, and baseline config for modified indicators.
 * @returns The rendered History configuration section.
 */
export function ConfigGeneratorHistorySection({
  historyMode,
  setHistoryMode,
  isHistoryModeChanged,
  runId,
  setRunId,
  fallbackToLocal,
  setFallbackToLocal,
  timeoutMs,
  setTimeoutMs,
  dbFilename,
  setDbFilename,
  windowSize,
  setWindowSize,
  maxRuns,
  setMaxRuns,
  isAdvancedHistoryOpen,
  setIsAdvancedHistoryOpen,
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
          {!isHistoryModeChanged && historyMode === 'auto' && (
            <span className="text-[10px] font-normal text-text-muted">(Using default)</span>
          )}
          {isHistoryModeChanged && <ModifiedDot />}
        </label>
        <select
          value={historyMode}
          onChange={(e) => {
            const newMode = e.target.value as HistoryMode;
            setHistoryMode(newMode);
            if (newMode === 'remote') {
              if (!timeoutMs) setTimeoutMs('5000');
            } else if (newMode !== 'disabled') {
              if (!dbFilename) setDbFilename('history.db');
              if (!windowSize) setWindowSize('50');
              if (!maxRuns) setMaxRuns('1000');
            }
          }}
          className={`w-full cursor-pointer rounded-md border bg-canvas px-2.5 py-1 text-xs text-text-ink transition-colors focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary ${
            isHistoryModeChanged
              ? 'border-accent-blue ring-1 ring-accent-blue/30'
              : 'border-border-default'
          }`}
        >
          <option value="auto">Auto (SQLite / DuckDB if installed)</option>
          <option value="enabled">Explicitly Enabled (requires @duckdb/node-api)</option>
          <option value="disabled">Disabled (Single-run only)</option>
          <option value="remote">Remote Zen Server / Team Hosting</option>
        </select>
      </div>

      {historyMode === 'remote' && (
        <div className="space-y-1.5 rounded-md border border-border-default bg-canvas p-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <EnvVarField label="Server URL" envVar={REMOTE_ENV.serverUrl} />
            <EnvVarField label="API Key" envVar={REMOTE_ENV.apiKey} />
            <EnvVarField
              label="Project ID"
              envVar={REMOTE_ENV.projectId}
              tooltip={`Uses process.env.${REMOTE_ENV.projectId}. Must match your API key's project scope — the server rejects ingestion with 403 when they differ.`}
            />
          </div>
          <div className="mt-2.5 flex items-start gap-2 rounded-md border border-l-2 border-border-default/70 border-l-accent-blue bg-surface-100/50 px-2.5 py-1.5 dark:bg-surface-100/30">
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

      {/* Advanced History Options Accordion (visible for Remote Zen Server or Explicitly Enabled local) */}
      {(historyMode === 'remote' || historyMode === 'enabled') && (
        <div className="rounded-md border border-border-default/70 bg-canvas/60">
          <button
            type="button"
            onClick={() => setIsAdvancedHistoryOpen(!isAdvancedHistoryOpen)}
            className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-left font-medium text-text-ink transition-colors hover:bg-surface-100/50 dark:text-text-on-primary dark:hover:bg-surface-100/20"
          >
            <span className="flex items-center gap-1.5 text-[11px]">
              <span>Advanced History Settings</span>
              {(historyMode === 'remote'
                ? runId !== initialConfig.runId ||
                  fallbackToLocal !== initialConfig.fallbackToLocal ||
                  timeoutMs !== initialConfig.timeoutMs
                : dbFilename !== initialConfig.dbFilename ||
                  windowSize !== initialConfig.windowSize ||
                  maxRuns !== initialConfig.maxRuns) && <ModifiedDot />}
            </span>
            <svg
              className={`size-3.5 text-text-muted transition-transform duration-200 ${
                isAdvancedHistoryOpen ? 'rotate-180' : ''
              }`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {isAdvancedHistoryOpen && (
            <div className="space-y-2 border-t border-border-default/70 bg-surface-50/30 p-2.5 pt-1.5 dark:bg-surface-100/20">
              {historyMode === 'remote' ? (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                        <span>Run ID (Optional)</span>
                        <InfoTooltip
                          text="Unique identifier for deduplication across sharded CI runs. When omitted, Zen Reports falls back to CI environment variables (ZEN_REPORTER_RUN_ID or GITHUB_RUN_ID), then a deterministic ID derived from the run's start time, name, and shard."
                          position="top"
                          isFirst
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
                    <div>
                      <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-ink dark:text-text-on-primary">
                        <span>Timeout (ms)</span>
                        {timeoutMs === '5000' && (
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
                        placeholder="5000"
                        className="w-full rounded-md border border-border-default bg-canvas px-2 py-1 text-xs text-text-ink focus:border-accent-blue focus:outline-hidden dark:text-text-on-primary"
                      />
                    </div>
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
                <div className="grid grid-cols-3 gap-2">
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
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
