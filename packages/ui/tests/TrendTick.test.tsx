import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { parseTrendDateParts, renderTrendTick } from '../src/components/trends/TrendTick';

describe('TrendTick', () => {
  it('parses ISO timestamps into date and time parts and returns null for non-dates', () => {
    expect(parseTrendDateParts('')).toBeNull();
    expect(parseTrendDateParts('Run #1')).toBeNull();
    const parts = parseTrendDateParts('2026-01-15T10:30:00.000Z');
    expect(parts).not.toBeNull();
    expect(parts).toHaveLength(2);
  });

  it('renders SVG tick group for timestamp and fallback label', () => {
    const { container } = render(
      <svg>
        {renderTrendTick({
          x: 10,
          y: 20,
          payload: { value: '2026-01-15T10:30:00.000Z' },
        })}
        {renderTrendTick({
          x: 30,
          y: 20,
          payload: { value: 'Run #5' },
        })}
      </svg>
    );

    expect(container.querySelectorAll('g').length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).toContain('Run #5');
  });
});
