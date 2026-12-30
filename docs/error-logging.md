# Error Logging

Zen Reports writes a JSONL diagnostics file — `zen-reports-errors.jsonl` inside the report output directory — whenever it encounters warnings or errors during a test run. It is enabled by default and is useful for debugging configuration problems, remote upload failures, and report generation issues without digging through CI logs.

## Enabling and Disabling

Two controls govern the feature:

- The `errorLog` option (`boolean`, default `true`).
- The `ZEN_REPORTS_ERROR_LOG` environment variable.

When the environment variable is set to a recognized value it takes precedence over the option — including forcing logging off even when `errorLog: true`. Recognized values: `false`, `0`, or `no` disable logging; `true`, `1`, or `yes` enable it. Unrecognized values are ignored and the option (default `true`) applies.

```ts
// zen.config.ts
export default {
  errorLog: false, // disable the diagnostics file
};
```

```bash
ZEN_REPORTS_ERROR_LOG=false npx playwright test
```

## Log File

| Property         | Behavior                                                                                                                                 |
| :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| Location         | `<outputDir>/zen-reports-errors.jsonl`                                                                                                   |
| Lifecycle        | Overwritten on every run — the first entry written is a fresh initialization header                                                      |
| Size cap         | 5 MB. Once exceeded, a `[TRUNCATED: log size limit reached]` warning is appended and further entries are skipped for the rest of the run |
| Failure handling | If the file cannot be written, the test run continues; the failure is reported on the console instead                                    |

The filename and size cap are fixed defaults and are not user-configurable.

## Entry Format

One JSON object per line:

| Field   | Presence | Description                                                                        |
| :------ | :------- | :--------------------------------------------------------------------------------- |
| `ts`    | always   | ISO 8601 timestamp                                                                 |
| `level` | always   | `WARN`, `ERROR`, or `FATAL` — plus `INFO`, used only for the initialization header |
| `stage` | always   | One of the stages listed below                                                     |
| `msg`   | always   | Human-readable description (URL credentials redacted)                              |
| `stack` | optional | Formatted stack trace, including the error `cause` chain                           |
| `ctx`   | optional | Structured metadata, with sensitive values redacted                                |

Stages: `Configuration`, `Test Collection`, `Attachment Processing`, `Report Generation`, and `Remote Upload`.

Example:

```json
{"ts":"2026-12-31T10:15:00.000Z","level":"INFO","stage":"Configuration","msg":"zen-reports error log initialized","ctx":{"nodeVersion":"v22.12.0","platform":"linux","arch":"x64","runner":"playwright","projectName":"frontend-e2e","testEnvironment":"staging"}}
{"ts":"2026-12-31T10:15:01.000Z","level":"WARN","stage":"Configuration","msg":"Unknown configuration key \"projctName\". Did you mean \"projectName\"?"}
{"ts":"2026-12-31T10:15:02.000Z","level":"FATAL","stage":"Configuration","msg":"Remote history mode requires an explicit project id: set \"history.projectId\" in your config or the ZEN_PROJECT_ID environment variable. Remote ingestion cannot derive a project id from the project name, so ingestion would fail once the run completes."}
```

## What Gets Logged

- **Startup configuration issues** — resolved configuration warnings are logged as `WARN` under the `Configuration` stage; fatal configuration errors (for example, remote history without a `projectId` or API key) are logged as `FATAL` before the run aborts.
- **System notices** — `systemNotices` entries prefixed with `error:` are logged as `ERROR`; `warning:`-prefixed and unprefixed notices are logged as `WARN`; `info:` notices are skipped. Notices mentioning remote or upload are attributed to the `Remote Upload` stage, all others to `Report Generation`.
- **Vitest reporter failures** — remote history fetch errors and report generation errors (which keep partial outputs) are logged directly as `ERROR` under the `Remote Upload` and `Report Generation` stages.
- **Playwright reporter** — these failures are not logged directly: a failed history refresh only prints a console warning, and remote ingestion problems reach the log through `error:`-prefixed system notices (see above).

## Redaction

Sensitive data is scrubbed before anything is written:

- Context keys matching `api-key`, `token`, `secret`, `password`, `authorization`, `auth`, `credential`, or `private-key` (case-insensitive) are redacted.
- Embedded `user:pass@` credentials in URLs and messages are replaced with `[REDACTED]`.
- Thrown values that are not `Error` objects are captured as a `rawError` string in `ctx`.

## Console Summary

When anything was logged during a run, both reporters print a one-line summary to stderr at the end of the run:

```text
⚠ zen-reports logged 2 errors and 1 warning to zen-report/zen-reports-errors.jsonl
```

If only truncation occurred, the summary points at the log file instead of counting entries.
