# Zen Reports MCP Server

The Zen Reports CLI includes a built-in, zero-dependency **Model Context Protocol (MCP)** stdio server (`npx zr mcp`) that lets AI coding agents (Pi, Claude Desktop, Antigravity, etc.) inspect your test history schema and run read-only SQL queries against your test reports.

## How It Works

When started, `zr mcp` automatically selects the backend based on your Zen configuration:

- **Remote mode:** If `history.serverUrl` and `history.apiKey` (or `ZEN_SERVER_URL` and `ZEN_SERVER_API_KEY`) are configured, queries are forwarded to your remote Zen Server (`GET /api/v1/schema` and `POST /api/v1/query`).
- **Local mode:** Otherwise, queries run locally against `<outputDir>/history.db` using Node's built-in `node:sqlite` in read-only mode. Local MCP mode requires an existing `history.db` and does not auto-migrate legacy `runs/*.jsonl` files (run `npx zr history migrate` or a local analytics command first).

You can override auto-detection with `--local` or `--remote`. If a local `history.db` exists and you want to guarantee queries go to the remote server, pass `--remote` explicitly:

```bash
npx zr mcp --local
npx zr mcp --remote
```

## Exposed Capabilities

### Tools

- **`get_schema`**: Returns the available tables, column names, data types, and nullability. AI agents call this first to understand the database structure.
- **`query_reports`**: Executes a single read-only `SELECT` or `WITH` SQL query with a bounded row limit (default `100`, max `500`). Write, DDL, and multi-statement queries are rejected. Local mode runs the SQLite SQL dialect; remote mode runs PostgreSQL dialect SQL against the Zen Server.

### Prompts

- **`debug_latest_failures`**: A built-in prompt template that instructs the AI client to inspect the schema, fetch the latest failing tests (including error messages, stack traces, file paths, and executor), and help debug them.

## Use Cases

- **Performance investigation:** _"What is the slowest test from the test run executed by `<executor>`?"_
- **Failure debugging:** _"Debug the latest test failures"_ — the agent fetches failing test details and stack traces, reads the corresponding source files in your workspace, and proposes fixes.
- **Flakiness & trend analysis:** _"Which tests failed most often in the last 10 runs?"_

## Configuration

Add `zen-reports` to your MCP client configuration (e.g., `.pi/mcp.json`, Claude Desktop `claude_desktop_config.json`, or Antigravity MCP settings):

```json
{
  "mcpServers": {
    "zen-reports": {
      "command": "npx",
      "args": ["zr", "mcp"]
    }
  }
}
```

To force remote mode without hardcoding secrets in `mcp.json`, configure `history.serverUrl` and `history.apiKey` in your Zen Reporter configuration (referencing environment variables such as `process.env.ZEN_SERVER_API_KEY`) or export `ZEN_SERVER_URL` and `ZEN_SERVER_API_KEY` in your shell environment:

```json
{
  "mcpServers": {
    "zen-reports": {
      "command": "npx",
      "args": ["zr", "mcp", "--remote"]
    }
  }
}
```

> **Security note:** Avoid putting `ZEN_SERVER_API_KEY` or other credentials directly into `mcp.json`, especially if the file is committed to version control.

## Examples

> **Tip:** Coding agents (such as `pi`) may default to searching your repository files unless you explicitly tell them to use the MCP server. Mentioning `zen-reports` or "the MCP server" in your prompt ensures they query your test history directly.

1. **Ask a natural-language question:**

   > "Using the `zen-reports` MCP server, what is the slowest test from the test run executed by GitHub Actions?"

   The agent calls `get_schema`, writes a `SELECT ... ORDER BY duration DESC LIMIT 1` query via `query_reports`, and returns the result.

2. **Debug failures:**
   Select the `debug_latest_failures` prompt in your MCP client (note that some clients, such as `pi`, may not support MCP-provided prompts), or ask directly in chat:

   > "Use the `zen-reports` MCP server to fetch and debug the latest test failures."

   The agent queries the most recent failing tests and correlates them with your local codebase.
