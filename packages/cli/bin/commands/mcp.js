import { createInterface } from 'node:readline';
import { readResolvedZenConfig, resolveRemoteHistoryConfig } from './common.js';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const REMOTE_TIMEOUT_MS = 10_000;

/** @type {{ dbPath: string, db: unknown } | null} */
let cachedLocalDb = null;

/**
 * Validates that a SQL string is a single read-only SELECT or WITH statement.
 *
 * @param {string} rawSql - The SQL query string to validate.
 * @returns {string} The trimmed SQL statement without a trailing semicolon.
 */
export function validateReadOnlySql(rawSql) {
  if (typeof rawSql !== 'string' || !rawSql.trim()) {
    throw new Error('SQL query must be a non-empty string.');
  }

  let sql = rawSql.trim();
  if (sql.endsWith(';')) {
    sql = sql.slice(0, -1).trim();
  }

  // Reject semicolons outside single-quoted string literals to prevent multi-statement queries.
  const withoutStrings = sql.replace(/'([^']|'')*'/g, "''");
  if (withoutStrings.includes(';')) {
    throw new Error('Multi-statement SQL queries are not allowed.');
  }

  if (!/^(select|with)\b/i.test(withoutStrings)) {
    throw new Error('Only read-only SELECT or WITH queries are allowed.');
  }

  const forbidden =
    /\b(insert|update|delete|drop|alter|create|truncate|replace|merge|grant|revoke|copy|attach|detach|pragma|call)\b/i;
  if (forbidden.test(withoutStrings)) {
    throw new Error('Write, DDL, or administrative SQL statements are not allowed.');
  }

  return sql;
}

/**
 * Clamps the requested row limit to the allowed [1, MAX_LIMIT] range.
 *
 * @param {unknown} rawLimit - Requested row limit.
 * @returns {number} Bounded integer limit.
 */
export function normalizeLimit(rawLimit) {
  if (rawLimit === undefined || rawLimit === null) {
    return DEFAULT_LIMIT;
  }
  const parsed = Number(rawLimit);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(parsed), MAX_LIMIT);
}

/**
 * Resolves whether the MCP server should query a remote Zen Server or local SQLite history.
 *
 * @param {string[]} args - CLI arguments passed to `mcp`.
 * @param {string} cwd - Current working directory.
 * @returns {{ mode: 'remote', serverUrl: string, apiKey: string } | { mode: 'local', historyDir: string }} Resolved backend configuration.
 */
export function resolveMcpBackend(args, cwd) {
  const forceLocal = args.includes('--local');
  const forceRemote = args.includes('--remote');
  const cliConfig = readResolvedZenConfig(cwd);
  const historyDir = cliConfig?.outputDir || 'zen-report';

  if (!forceLocal) {
    const remote = resolveRemoteHistoryConfig(cwd, historyDir);
    if (remote) {
      return {
        mode: 'remote',
        serverUrl: remote.serverUrl.replace(/\/+$/, ''),
        apiKey: remote.apiKey,
      };
    }
    if (forceRemote) {
      throw new Error(
        'Remote mode requested (--remote), but remote history is not configured. Set "history.serverUrl" and "history.apiKey" in your Zen config or ZEN_SERVER_URL / ZEN_SERVER_API_KEY.'
      );
    }
  }

  return { mode: 'local', historyDir };
}

/**
 * Executes a GET or POST JSON request against the remote Zen Server.
 *
 * @param {string} url - Full endpoint URL.
 * @param {string} apiKey - API key for authentication.
 * @param {{ method?: string, body?: unknown }} [options] - Optional fetch options.
 * @returns {Promise<unknown>} Parsed JSON response payload.
 */
async function fetchRemoteJson(url, apiKey, options = {}) {
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
  });

  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || response.statusText };
  }

  if (!response.ok) {
    throw new Error(data?.error || `Remote server returned HTTP ${response.status}`);
  }

  return data;
}

/**
 * Opens a local SQLite connection to the workspace's history.db.
 *
 * @param {string} cwd - Current working directory.
 * @param {string} historyDir - Report output directory name.
 * @returns {Promise<unknown>} The opened SQLite database connection.
 */
async function openLocalSqlite(cwd, historyDir) {
  const path = await import('node:path');
  const fs = await import('node:fs');
  const dbPath = path.join(cwd, historyDir, 'history.db');
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Local history database not found at "${dbPath}".`);
  }

  if (cachedLocalDb && cachedLocalDb.dbPath === dbPath) {
    return cachedLocalDb.db;
  }

  if (cachedLocalDb && cachedLocalDb.dbPath !== dbPath) {
    try {
      cachedLocalDb.db.close();
    } catch {
      /* best-effort close of a stale connection when the history path changes */
    }
  }

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  cachedLocalDb = { dbPath, db };
  return db;
}

/**
 * Introspects the database schema from either remote Zen Server or local SQLite.
 *
 * @param {{ mode: 'remote', serverUrl: string, apiKey: string } | { mode: 'local', historyDir: string }} backend - Resolved backend.
 * @param {string} cwd - Current working directory.
 * @returns {Promise<unknown>} Schema response object with tables and columns.
 */
export async function getSchema(backend, cwd) {
  if (backend.mode === 'remote') {
    return fetchRemoteJson(`${backend.serverUrl}/api/v1/schema`, backend.apiKey);
  }

  const db = await openLocalSqlite(cwd, backend.historyDir);
  const objects = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )
    .all();

  const tables = [];
  for (const object of objects) {
    const tableName = String(object.name);
    const safeTableName = tableName.replace(/"/g, '""');
    const columnRows = db.prepare(`PRAGMA table_info("${safeTableName}")`).all();
    tables.push({
      name: tableName,
      columns: columnRows.map((column) => ({
        name: String(column.name),
        type: String(column.type),
        nullable: column.notnull === 0,
      })),
    });
  }

  return { tables };
}

/**
 * Executes a read-only SQL query against either remote Zen Server or local SQLite.
 *
 * @param {{ mode: 'remote', serverUrl: string, apiKey: string } | { mode: 'local', historyDir: string }} backend - Resolved backend.
 * @param {string} cwd - Current working directory.
 * @param {string} rawSql - SQL query string.
 * @param {number} [rawLimit] - Optional row limit.
 * @returns {Promise<{ columns: string[], rows: Record<string, unknown>[], rowCount: number, truncated: boolean }>} Query result payload.
 */
export async function queryReports(backend, cwd, rawSql, rawLimit) {
  const sql = validateReadOnlySql(rawSql);
  const limit = normalizeLimit(rawLimit);

  if (backend.mode === 'remote') {
    return fetchRemoteJson(`${backend.serverUrl}/api/v1/query`, backend.apiKey, {
      method: 'POST',
      body: { sql, limit },
    });
  }

  const db = await openLocalSqlite(cwd, backend.historyDir);
  const boundedSql = `SELECT * FROM (${sql}) AS _q LIMIT ${limit + 1}`;
  const allRows = db.prepare(boundedSql).all();
  const truncated = allRows.length > limit;
  const rows = truncated ? allRows.slice(0, limit) : allRows;
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return {
    columns,
    rows,
    rowCount: rows.length,
    truncated,
  };
}

const TOOLS = [
  {
    name: 'get_schema',
    description:
      'Inspect available tables, column names, and data types in the Zen Reports database (local SQLite or remote Zen Server). Call this first before writing SQL.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'query_reports',
    description:
      'Execute a read-only SELECT or WITH SQL query against Zen Reports test history (local SQLite or remote Zen Server). Local queries use the SQLite dialect; remote queries use PostgreSQL.',
    inputSchema: {
      type: 'object',
      properties: {
        sql: {
          type: 'string',
          description: 'Single read-only SELECT or WITH SQL statement.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_LIMIT,
          default: DEFAULT_LIMIT,
          description: `Maximum number of rows to return (default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}).`,
        },
      },
      required: ['sql'],
      additionalProperties: false,
    },
  },
];

const PROMPTS = [
  {
    name: 'debug_latest_failures',
    description: 'Fetch the latest failing tests with error details and help debug them.',
    arguments: [],
  },
];

/**
 * Handles a single JSON-RPC 2.0 request and returns a response object (or null for notifications).
 *
 * @param {object} msg - Parsed JSON-RPC 2.0 message.
 * @param {{ mode: 'remote', serverUrl: string, apiKey: string } | { mode: 'local', historyDir: string }} backend - Resolved backend.
 * @param {string} cwd - Current working directory.
 * @returns {Promise<object | null>} JSON-RPC 2.0 response or null.
 */
export async function handleJsonRpcMessage(msg, backend, cwd) {
  const { id, method, params } = msg || {};

  if (method === 'notifications/initialized' || id === undefined) {
    return null;
  }

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: {},
            prompts: {},
          },
          serverInfo: {
            name: 'zen-reports-mcp',
            version: '1.0.0',
          },
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};

      if (toolName === 'get_schema') {
        const schema = await getSchema(backend, cwd);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(schema, null, 2) }],
          },
        };
      }

      if (toolName === 'query_reports') {
        const data = await queryReports(backend, cwd, toolArgs.sql, toolArgs.limit);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      };
    }

    if (method === 'prompts/list') {
      return { jsonrpc: '2.0', id, result: { prompts: PROMPTS } };
    }

    if (method === 'prompts/get') {
      if (params?.name === 'debug_latest_failures') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Fetch the latest failing tests and help debug them.',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: 'Call get_schema to inspect the Zen Reports tables, then use query_reports to find the failing tests from the most recent test run (including error messages, stack traces, file paths, and executor). Summarize the failures and help me debug them.',
                },
              },
            ],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown prompt: ${params?.name}` },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    if (method === 'tools/call') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: err?.message || String(err) }],
          isError: true,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err?.message || String(err) },
    };
  }
}

/**
 * Starts the Zen Reports MCP server over stdio (newline-delimited JSON-RPC 2.0).
 *
 * @param {string[]} args - CLI arguments passed to `mcp`.
 * @param {string} cwd - Current working directory.
 * @returns {Promise<void>} Resolves when stdin closes.
 */
export async function handleMcp(args, cwd) {
  const backend = resolveMcpBackend(args, cwd);
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        })}\n`
      );
      continue;
    }

    const response = await handleJsonRpcMessage(msg, backend, cwd);
    if (response !== null) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  }
}
