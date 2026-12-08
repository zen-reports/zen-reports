import type { ResultSummary, TestCase } from '@zen-reports/zen-core';
import { describe, expect, it } from 'vitest';
import { buildRunId, flattenRunRows, RUN_ROW_FIELDS, slugify } from '../src/runHistory.js';

describe('runHistory', () => {
  it('slugify normalizes names to URL/file-safe slugs', () => {
    expect(slugify('  My Test Run #1!  ')).toBe('my-test-run-1');
    expect(slugify('---Hello___World---')).toBe('hello-world');
    expect(slugify('')).toBe('');
  });

  it('buildRunId handles explicitRunId, shards, and default format', () => {
    // Explicit run id is a prefix: suite name and shard suffix are still appended
    expect(buildRunId('2026-01-01T00:00:00.000Z', 'Run', null, 'custom-id')).toBe('custom-id__run');
    // Unsafe characters in an explicit id are slugified, not embedded raw
    expect(buildRunId('2026-01-01T00:00:00.000Z', 'My Run', null, 'Foo Bar/Baz::Q x_y')).toBe(
      'foo-bar-baz-q-x-y__my-run'
    );
    expect(
      buildRunId('2026-01-01T00:00:00.000Z', 'My Run', { current: 2, total: 4 }, 'gh-run-123')
    ).toBe('gh-run-123__my-run__shard2of4');
    // Same CI run, different suite -> different run id (no server upsert collision)
    expect(
      buildRunId('2026-01-01T00:00:00.000Z', 'Unit Tests', null, 'gh-run-123') ===
        buildRunId('2026-01-01T00:00:00.000Z', 'E2E Tests', null, 'gh-run-123')
    ).toBe(false);
    expect(buildRunId('2026-01-01T00:00:00.000Z', 'My Run', null)).toBe(
      '2026-01-01T00-00-00-000Z__my-run'
    );
    expect(buildRunId('2026-01-01T00:00:00.000Z', 'My Run', { current: 2, total: 4 })).toBe(
      '2026-01-01T00-00-00-000Z__my-run__shard2of4'
    );
    expect(buildRunId('2026-01-01T00:00:00.000Z', 'My Run', { current: 1, total: 1 })).toBe(
      '2026-01-01T00-00-00-000Z__my-run'
    );
  });

  it('flattenRunRows emits a single schema-complete row when testCases is empty', () => {
    const summary: ResultSummary = {
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      flaky: 0,
      timedOut: 0,
      interrupted: 0,
      duration: 0,
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T00:00:00.000Z',
      numberOfProjects: 1,
    };

    const rows = flattenRunRows(
      'run-1',
      'Empty Run',
      'Zen',
      summary,
      '2026-01-01T00:00:00.000Z',
      []
    );

    expect(rows).toHaveLength(1);
    for (const field of RUN_ROW_FIELDS) {
      expect(rows[0]).toHaveProperty(field);
    }
    expect(rows[0].run_id).toBe('run-1');
    expect(rows[0].title).toBeNull();
  });

  it('flattenRunRows maps test cases, step categories, retries, and errors', () => {
    const summary: ResultSummary = {
      total: 2,
      passed: 1,
      failed: 1,
      skipped: 0,
      flaky: 0,
      timedOut: 0,
      interrupted: 0,
      duration: 500,
      totalSequentialDuration: 600,
      workers: 2,
      numberOfProjects: 1,
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T00:00:01.000Z',
    };

    const testCases: TestCase[] = [
      {
        title: 'retried pass',
        parent: 'Suite A',
        describePath: ['Root', 'Suite A'],
        project: 'chromium',
        fileName: 'a.spec.ts',
        status: 'passed',
        duration: 123.6,
        attempts: 2,
        failedAttempts: [{ status: 'failed', duration: 50, error: null }],
        tags: ['@smoke'],
      },
      {
        title: 'failed test',
        parent: 'Suite B',
        project: 'firefox',
        fileName: 'b.spec.ts',
        status: 'failed',
        duration: 200,
        attempts: 1,
        errors: [
          {
            name: 'Error',
            message: 'Assertion failed',
            stack: 'Error: Assertion failed\n  at b.spec.ts:10',
            location: { file: 'b.spec.ts', line: 10, column: 5 },
            snippet: '',
            cause: null,
          },
        ],
      },
    ];

    const rows = flattenRunRows(
      'run-2',
      'Full Run',
      'Zen',
      summary,
      '2026-01-01T00:00:01.000Z',
      testCases,
      { assertions: 3, actions: 5, network: 1, hooks: 2, waits: 0, others: 4 }
    );

    expect(rows).toHaveLength(2);
    expect(rows[0].suite).toBe('Root > Suite A');
    expect(rows[0].duration_ms).toBe(124);
    expect(rows[0].passed_on_retry).toBe(true);
    expect(rows[0].failed_attempts).toBe(1);
    expect(rows[0].tags).toEqual(['@smoke']);
    expect(rows[0].step_assertions).toBe(3);

    expect(rows[1].suite).toBe('Suite B');
    expect(rows[1].passed_on_retry).toBe(false);
    expect(rows[1].error_message).toBe('Assertion failed');
    expect(rows[1].error_file).toBe('b.spec.ts');
    expect(rows[1].error_line).toBe(10);
  });
});
