/**
 * Prints CLI usage instructions and available subcommands to stdout.
 */
export function printHelp() {
  console.log(`
Zen Reporter CLI

Usage:
  npx zr show [--remote]                Serve and view the HTML report (--remote uses remote server)
  npx zr summary                        Output Markdown summary snippet for current run results
  npx zr env                            Print environment details (versions, OS)
  npx zr version, -v, --version         Print CLI version
  npx zr help, -h, --help               Print this help message
  npx zr history [--remote]             List historic runs (default 25; use --all, --limit <N>, --remote)
  npx zr history runs                   Same as above
  npx zr history flaky                  Tests that failed in some runs and passed in others
  npx zr history regressions            Tests that passed in one run, failed in the next (latest regression per test)
  npx zr history slow [--limit N]       Slowest tests across runs (default 10)
  npx zr history trends [passrate]      Per-run pass rate over time (default 25; use --all or --limit <N>)
  npx zr history trends duration        Per-run execution duration trend over time
  npx zr history report                 Generate history.json and sync index.html for report history inspection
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
  npx zr history query "<SQL>"          Arbitrary SQL; table "runs" = read_json of runs/*.jsonl

History Display Options:
  --all                                 Show all records (bypass default 25 limit)
  --limit <N>                           Limit output to N records
  -e, --export [filename]               Export table dataset to RFC 4180 CSV file (defaults to <historyDir>/<name>.csv)
`);
}
