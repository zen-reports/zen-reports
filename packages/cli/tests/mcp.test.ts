import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleJsonRpcMessage, normalizeLimit, validateReadOnlySql } from '../bin/commands/mcp.js';

describe('MCP server', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('validateReadOnlySql', () => {
    it('accepts valid SELECT and WITH queries and strips trailing semicolon', () => {
      expect(validateReadOnlySql('SELECT * FROM runs;')).toBe('SELECT * FROM runs');
      expect(validateReadOnlySql("WITH r AS (SELECT 'a;b' AS x) SELECT * FROM r")).toBe(
        "WITH r AS (SELECT 'a;b' AS x) SELECT * FROM r"
      );
    });

    it('rejects empty, multi-statement, and write/DDL queries', () => {
      expect(() => validateReadOnlySql('')).toThrow();
      expect(() => validateReadOnlySql('SELECT 1; SELECT 2')).toThrow();
      expect(() => validateReadOnlySql('DELETE FROM runs')).toThrow();
      expect(() => validateReadOnlySql('DROP TABLE runs')).toThrow();
      expect(() => validateReadOnlySql('INSERT INTO runs VALUES (1)')).toThrow();
    });
  });

  describe('normalizeLimit', () => {
    it('defaults to 100 and clamps to 500', () => {
      expect(normalizeLimit(undefined)).toBe(100);
      expect(normalizeLimit(0)).toBe(100);
      expect(normalizeLimit(25)).toBe(25);
      expect(normalizeLimit(999)).toBe(500);
    });
  });

  describe('handleJsonRpcMessage', () => {
    const remoteBackend = {
      mode: 'remote' as const,
      serverUrl: 'http://localhost:3000',
      apiKey: 'test-key',
    };

    it('handles initialize and notifications/initialized', async () => {
      const initRes = await handleJsonRpcMessage(
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
        remoteBackend,
        process.cwd()
      );
      expect(initRes).toMatchObject({
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'zen-reports-mcp' },
        },
      });

      const notificationRes = await handleJsonRpcMessage(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        remoteBackend,
        process.cwd()
      );
      expect(notificationRes).toBeNull();
    });

    it('lists tools and prompts', async () => {
      const toolsRes = (await handleJsonRpcMessage(
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        remoteBackend,
        process.cwd()
      )) as { result: { tools: { name: string }[] } };
      expect(toolsRes.result.tools.map((t) => t.name)).toEqual(['get_schema', 'query_reports']);

      const promptsRes = (await handleJsonRpcMessage(
        { jsonrpc: '2.0', id: 3, method: 'prompts/get', params: { name: 'debug_latest_failures' } },
        remoteBackend,
        process.cwd()
      )) as { result: { messages: unknown[] } };
      expect(promptsRes.result.messages).toHaveLength(1);
    });

    it('forwards get_schema and query_reports to remote Zen Server', async () => {
      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ tables: [{ name: 'runs', columns: [] }] }), {
            status: 200,
          })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              columns: ['name', 'duration'],
              rows: [{ name: 'slow test', duration: 1234 }],
              rowCount: 1,
              truncated: false,
            }),
            { status: 200 }
          )
        );

      const schemaRes = (await handleJsonRpcMessage(
        {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'get_schema', arguments: {} },
        },
        remoteBackend,
        process.cwd()
      )) as { result: { isError?: boolean } };
      expect(schemaRes.result.isError).toBeUndefined();
      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        'http://localhost:3000/api/v1/schema',
        expect.objectContaining({ method: 'GET' })
      );

      const queryRes = (await handleJsonRpcMessage(
        {
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: {
            name: 'query_reports',
            arguments: { sql: 'SELECT name, duration FROM tests', limit: 10 },
          },
        },
        remoteBackend,
        process.cwd()
      )) as { result: { isError?: boolean } };
      expect(queryRes.result.isError).toBeUndefined();
      expect(fetchMock).toHaveBeenNthCalledWith(
        2,
        'http://localhost:3000/api/v1/query',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ sql: 'SELECT name, duration FROM tests', limit: 10 }),
        })
      );
    });
  });
});

describe('MCP local SQLite mode', () => {
  it('introspects schema and answers read-only queries from local history.db', async () => {
    const root = mkdtempSync(join(tmpdir(), 'zen-mcp-local-'));
    try {
      mkdirSync(join(root, 'zen-report'), { recursive: true });
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(join(root, 'zen-report', 'history.db'));
      db.exec('CREATE TABLE runs (run_id TEXT PRIMARY KEY, run_name TEXT NOT NULL);');
      db.exec("INSERT INTO runs VALUES ('r1', 'Nightly');");
      db.close();

      const backend = { mode: 'local' as const, historyDir: 'zen-report' };

      const schemaRes = (await handleJsonRpcMessage(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'get_schema', arguments: {} },
        },
        backend,
        root
      )) as { result: { content: { text: string }[]; isError?: boolean } };
      expect(schemaRes.result.isError).toBeUndefined();
      const schema = JSON.parse(schemaRes.result.content[0].text) as {
        tables: { name: string }[];
      };
      expect(schema.tables.map((t) => t.name)).toContain('runs');

      const queryRes = (await handleJsonRpcMessage(
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'query_reports',
            arguments: { sql: 'SELECT run_name FROM runs', limit: 10 },
          },
        },
        backend,
        root
      )) as { result: { content: { text: string }[]; isError?: boolean } };
      expect(queryRes.result.isError).toBeUndefined();
      const data = JSON.parse(queryRes.result.content[0].text) as {
        rows: { run_name: string }[];
        rowCount: number;
      };
      expect(data.rows).toHaveLength(1);
      expect(data.rows[0].run_name).toBe('Nightly');

      const writeRes = (await handleJsonRpcMessage(
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'query_reports', arguments: { sql: 'DELETE FROM runs' } },
        },
        backend,
        root
      )) as { result: { isError?: boolean } };
      expect(writeRes.result.isError).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
