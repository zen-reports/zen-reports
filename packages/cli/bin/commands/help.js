/**
 * Prints CLI usage instructions and available subcommands to stdout.
 */
export function printHelp() {
  console.log(`
Zen Reports CLI

Usage:
  npx zr show [--remote]                Serve and view the HTML report (--remote uses remote server)
  npx zr summary                        Output Markdown summary snippet for current run results
  npx zr summary --remote               Summarize the latest run from the configured remote server
  npx zr summary --projects             Per-project breakdown table for the current run
  npx zr summary --files                Per-spec-file breakdown table for the current run
  npx zr env                            Print environment details (versions, OS)
  npx zr mcp [--local | --remote]       Start stdio MCP server for AI agents (local DuckDB or remote Zen Server)
  npx zr version, -v, --version         Print CLI version
  npx zr help, -h, --help               Print this help message
  npx zr history [--remote]             List historic runs (default 25; use --all, --limit <N>, --remote)
                                          [--project <ID>] [--window-size <N> with --remote]
  npx zr history runs                   Same as above
  npx zr history projects [--remote]    List projects with recorded runs (run count, last run, status)
  npx zr history health [--timeout N]   Check remote server availability (pings /health; exit 0 if available, else 1)
  npx zr history flaky                  Tests that failed in some runs and passed in others
  npx zr history regressions            Tests that passed in one run, failed in the next (latest regression per test)
  npx zr history files                  Per-spec-file summary across runs
                                          [--project <ID>] [--project-name <NAME>] [--file <FILE>] [--run-id <ID>]
  npx zr history tests                  Per-test summary across runs
                                          [--project <ID>] [--project-name <NAME>] [--file <FILE>] [--run-id <ID>]
  npx zr history slow [--limit N]       Slowest tests across runs (default 10)
  npx zr history trends [passrate]      Per-run pass rate over time (default 25; use --all or --limit <N>)
  npx zr history trends duration        Per-run execution duration trend over time
  npx zr history report                 Generate history.json and sync index.html for report history inspection
                                          [--project <ID>] [--window-size <N>]
  npx zr history clean [options]        Clean SQLite history runs and delete orphaned disk attachments
                                          --all                 Remove all historical runs
                                          --recent <N>          Delete the most recent N runs
                                          --keep <N>            Retain latest N runs, deleting older ones
                                          --run-id <ID>         Delete a specific run by ID
                                          --run-name <NAME>     Delete run by unique name (warns if ambiguous)
                                          --dry-run             Preview what would be removed without deleting
                                          --vacuum              Force VACUUM repacking (default for >= 10 runs or --all)
                                          --no-vacuum           Skip VACUUM repacking
                                          -y, --yes             Skip confirmation prompt
  npx zr history vacuum                 Directly repack SQLite history.db with VACUUM to reclaim free space
  npx zr history migrate [--clean]      Migrate historical .jsonl runs into SQLite history.db
  npx zr history upload                 Upload local fallback runs from SQLite to remote server
  npx zr history query "<SQL>"          Arbitrary DuckDB SQL against the history_src view
                                          (SQLite history.db or JSONL fallback)

History Display Options:
  --all                                 Show all records (bypass default 25 limit)
  --limit <N>                           Limit output to N records
  -e, --export [filename]               Export table dataset to RFC 4180 CSV file (defaults to <historyDir>/<name>.csv)

Remote History Options (--remote: runs, report, projects, show, flaky, regressions, slow, trends, files, tests):
  --server-url <URL>                    Remote server URL (overrides ZEN_SERVER_URL and Zen config)
  --api-key <KEY>                       Remote API key (overrides ZEN_SERVER_API_KEY and Zen config)
  --project-id <ID>                     Project binding for the API key (overrides ZEN_PROJECT_ID and Zen config)
  --project <ID>                        Scope the query to a project ID (local or remote; discover IDs with "zr history projects")
  --execution-env <NAME>                Filter runs by execution environment (local or remote)
  --test-env <NAME>                     Filter runs by test environment (local or remote)
  --window-size <N>                     Number of recent runs to include in the query (remote and "history report")

Notes:
  - Analytics (flaky, regressions, slow, files, tests, trends) accept --remote to query the remote server's /api/v1/history aggregates; they fall back to local DuckDB history when --remote is omitted or the server lacks that endpoint. The "query" subcommand is local-only.
  - --project <ID>, --execution-env <NAME>, and --test-env <NAME> scope queries in both local and remote history; use --project-name <NAME> on local files/tests to match by runner project name.
  - "zr history report --remote" against servers without /api/v1/history writes history.json with runs only (empty analytics sections).

Summary Table Options:
  --limit <N>                           Limit table output to N rows
  -e, --export [filename]               Export table dataset to RFC 4180 CSV file (defaults to <historyDir>/<name>.csv)
`);
}
