import { describe, expect, it } from 'vitest';
import { buildRunId, slugify } from '../src/runHistory.js';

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
});
