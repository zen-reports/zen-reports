import { cloneElement, type ReactElement } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => (
      <div style={{ width: 800, height: 300 }}>
        {/* eslint-disable-next-line @eslint-react/no-clone-element */}
        {cloneElement(children, { width: 800, height: 300 } as Record<string, unknown>)}
      </div>
    ),
  };
});

import {
  renderCategoryTooltip,
  StepCategoryChart,
  type StepCategoryChartPoint,
} from '../src/components/trends/step-category/StepCategoryChart';

const mockChartData: StepCategoryChartPoint[] = [
  {
    id: 'run-1',
    name: 'Run #1',
    started_at: '2026-01-01T10:00:00.000Z',
    run_total: 10,
    hasStepData: true,
    Assertions: 50,
    Actions: 30,
    Network: 20,
  },
  {
    id: 'run-2',
    name: 'Run #2',
    started_at: '2026-01-02T10:00:00.000Z',
    run_total: 12,
    hasStepData: true,
    Assertions: 60,
    Actions: 25,
    Network: 15,
  },
];

describe('StepCategoryChart', () => {
  it('renders in percentage mode and count mode without errors', () => {
    const { container, rerender } = render(
      <StepCategoryChart chartData={mockChartData} viewMode="percent" />
    );

    expect(container.querySelector('.recharts-wrapper')).toBeInTheDocument();

    rerender(<StepCategoryChart chartData={mockChartData} viewMode="count" />);
    expect(container.querySelector('.recharts-wrapper')).toBeInTheDocument();
  });

  it('renders custom category tooltip when active with payload', () => {
    const tooltip = renderCategoryTooltip(
      {
        active: true,
        payload: [
          {
            name: 'Assertions',
            value: 50,
            color: '#22c55e',
            payload: mockChartData[0],
          },
        ],
        label: 'Run #1',
      } as unknown as Parameters<typeof renderCategoryTooltip>[0],
      'percent'
    );

    const { container } = render(<>{tooltip}</>);
    expect(container.textContent).toContain('Assertions');
  });
});
