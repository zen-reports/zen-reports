import { useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  TooltipContentProps,
} from 'recharts';
import type { ProjectStats } from '@zen-reports/zen-core/browser';
import LearnMoreButton from '@/components/shared/LearnMoreButton';

export interface ProjectFlakyRateChartProps {
  projectStats: ProjectStats[];
  title?: string;
  onOpenGuide?: () => void;
}

interface ChartDataItem {
  name: string;
  'Flaky Tests': number;
  'Flaky Rate (%)': number;
  total: number;
  executed: number;
}

const renderTooltip = (props: TooltipContentProps) => {
  const { active, payload, label } = props;
  if (!active || !payload || payload.length === 0) return null;
  const data = payload[0]?.payload as ChartDataItem;
  if (!data) return null;

  return (
    <div className="p-3 text-text-ink dark:text-text-on-primary">
      <div className="mb-1 border-b border-border-default pb-1 text-xs font-bold">{label}</div>
      <div className="space-y-1 text-xs">
        <div className="flex justify-between gap-4">
          <span className="text-text-body-mid dark:text-text-muted">Executed Tests:</span>
          <span className="font-bold tabular-nums">{data.executed}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="flex items-center gap-1.5 text-warning-600 dark:text-warning-500">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: 'var(--color-status-chart-flaky)' }}
            />
            Flaky Test Cases:
          </span>
          <span className="font-bold text-warning-600 tabular-nums dark:text-warning-500">
            {data['Flaky Tests']}
          </span>
        </div>
        <div className="flex justify-between gap-4 border-t border-border-default pt-1 font-semibold">
          <span className="text-warning-600 dark:text-warning-500">Flakiness Rate:</span>
          <span className="font-bold text-warning-600 tabular-nums dark:text-warning-500">
            {data['Flaky Rate (%)']}%
          </span>
        </div>
      </div>
    </div>
  );
};

const LegendFormatter = (value: string) => {
  return (
    <span
      className="inline-flex items-center align-middle"
      style={{
        color: 'var(--color-text-ink)',
        fontSize: '12px',
        fontWeight: 500,
      }}
    >
      {value}
    </span>
  );
};

/**
 * Renders the Flaky Test Count & Retry Rate by Project bar chart with optional guide modal.
 * @param projectStats - Per-project statistics including flaky counts, rates, and executed test totals.
 * @param title - Section heading for the chart.
 * @param onOpenGuide - Opens the chart's Learn More guide modal when provided.
 * @returns The rendered flaky rate chart section.
 */
export default function ProjectFlakyRateChart({
  projectStats,
  title = 'Flaky Test Count & Retry Rate by Project',
  onOpenGuide,
}: ProjectFlakyRateChartProps) {
  const maxLen = useMemo(
    () => projectStats.reduce((max, p) => Math.max(max, p.name.length), 0),
    [projectStats]
  );
  const yAxisWidth = Math.max(80, Math.min(240, maxLen * 8 + 24));

  const data: ChartDataItem[] = useMemo(
    () =>
      projectStats.map((p) => ({
        name: p.name,
        'Flaky Tests': p.flakyCount,
        'Flaky Rate (%)': p.flakyRate,
        total: p.total,
        executed: p.executed,
      })),
    [projectStats]
  );

  const hasFlakyData = useMemo(
    () => projectStats.length > 0 && data.some((d) => d['Flaky Tests'] > 0),
    [projectStats, data]
  );

  return (
    <div className="flex flex-col justify-between rounded-md border border-border-default bg-surface-50 p-5 shadow-xs">
      <div className="mb-3">
        <div className="flex items-center gap-2">
          <h3 className="text-lg font-bold text-text-ink dark:text-text-on-primary">{title}</h3>
          {onOpenGuide && <LearnMoreButton onClick={onOpenGuide} />}
        </div>
        <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
          Cross-project comparison of unstable/flaky test occurrences and retry dependency
        </p>
      </div>

      {!hasFlakyData ? (
        <div className="flex h-75 flex-col items-center justify-center rounded-md border border-dashed border-border-default bg-surface-100/50 p-6 text-center">
          <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-surface-200 text-text-muted">
            <svg
              className="size-5 text-text-body-mid dark:text-text-muted"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </div>
          <p className="text-sm font-semibold text-text-ink dark:text-text-on-primary">
            No flaky tests detected in current run
          </p>
          <p className="mt-1 text-xs text-text-body-mid dark:text-text-muted">
            All test cases executed without requiring retries to pass.
          </p>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={260}>
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
            barSize={18}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--color-border-chart)"
              horizontal={false}
            />
            <XAxis type="number" fontSize={12} tick={{ fill: 'var(--color-text-muted)' }} />
            <YAxis
              type="category"
              dataKey="name"
              width={yAxisWidth}
              fontSize={12}
              tick={{ fill: 'var(--color-text-ink)' }}
            />
            <Tooltip
              content={renderTooltip}
              wrapperStyle={{
                backgroundColor: 'var(--color-canvas)',
                border: '1px solid var(--color-border-default)',
                borderRadius: '0.5rem',
                boxShadow:
                  '0 10px 25px -5px rgba(0, 0, 0, 0.25), 0 8px 10px -6px rgba(0, 0, 0, 0.25)',
                outline: 'none',
              }}
            />
            <Legend
              iconType="circle"
              formatter={LegendFormatter}
              wrapperStyle={{
                paddingTop: '8px',
                textAlign: 'center',
                width: '100%',
                fontSize: '12px',
              }}
            />
            <Bar
              dataKey="Flaky Tests"
              fill="var(--color-status-chart-flaky)"
              radius={[0, 4, 4, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
