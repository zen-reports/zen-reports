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

export interface ProjectVolumeCoverageChartProps {
  projectStats: ProjectStats[];
  title?: string;
  onOpenGuide: () => void;
}

const colorMap: Record<string, string> = {
  Executed: 'var(--color-status-chart-passed)',
  Skipped: 'var(--color-status-chart-skipped)',
};

const LegendFormatter = (value: string) => {
  return (
    <span style={{ color: 'var(--color-text-ink)', fontSize: '12px', fontWeight: 500 }}>
      {value}
    </span>
  );
};

interface ChartDataItem {
  name: string;
  Executed: number;
  Skipped: number;
  'Coverage Density (%)': number;
  total: number;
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
          <span className="text-text-body-mid dark:text-text-muted">Total Tests:</span>
          <span className="font-bold tabular-nums">{data.total}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="flex items-center gap-1.5 text-success-600 dark:text-success-500">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: colorMap['Executed'] }}
            />
            Executed Tests:
          </span>
          <span className="font-bold tabular-nums">{data.Executed}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: colorMap['Skipped'] }}
            />
            Skipped Tests:
          </span>
          <span className="font-bold tabular-nums">{data.Skipped}</span>
        </div>
        <div className="flex justify-between gap-4 border-t border-border-default pt-1 font-semibold">
          <span className="text-warning-600 dark:text-warning-500">Coverage Density:</span>
          <span className="font-bold text-warning-600 tabular-nums dark:text-warning-500">
            {data['Coverage Density (%)']}%
          </span>
        </div>
      </div>
    </div>
  );
};

export default function ProjectVolumeCoverageChart({
  projectStats,
  title = 'Test Volume & Coverage Density per Project',
  onOpenGuide,
}: ProjectVolumeCoverageChartProps) {
  const maxLen = projectStats.reduce((max, p) => Math.max(max, p.name.length), 0);
  const yAxisWidth = Math.max(80, Math.min(240, maxLen * 8 + 24));

  const data: ChartDataItem[] = projectStats.map((p) => {
    const executed = p.total - p.skipped;
    const coverageDensity = p.total > 0 ? Math.round((executed / p.total) * 100) : 0;
    return {
      name: p.name,
      Executed: executed,
      Skipped: p.skipped,
      'Coverage Density (%)': coverageDensity,
      total: p.total,
    };
  });

  const chartHeight = Math.max(300, projectStats.length * 40 + 80);

  return (
    <div className="flex flex-col justify-between rounded-md border border-border-default bg-surface-50 p-5 shadow-xs">
      <div className="mb-3">
        <div className="flex items-center gap-2.5">
          <h3 className="text-lg font-semibold text-text-ink dark:text-text-on-primary">{title}</h3>
          <LearnMoreButton onClick={onOpenGuide} />
        </div>
        <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
          Executed vs skipped test load and active test coverage density across projects
        </p>
      </div>

      {projectStats.length === 0 ? (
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
                d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M3.75 4.5h16.5m-16.5 3.75h16.5"
              />
            </svg>
          </div>
          <p className="text-sm font-semibold text-text-ink dark:text-text-on-primary">
            No project data available for current run
          </p>
          <p className="mt-1 text-xs text-text-body-mid dark:text-text-muted">
            No test cases were executed or matched the criteria.
          </p>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={chartHeight}>
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
            barSize={18}
            barGap={4}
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
              formatter={LegendFormatter}
              iconType="circle"
              wrapperStyle={{
                paddingTop: '8px',
                textAlign: 'center',
                width: '100%',
                fontSize: '12px',
              }}
            />
            <Bar
              dataKey="Executed"
              stackId="a"
              fill="var(--color-status-chart-passed)"
              radius={[0, 0, 0, 0]}
            />
            <Bar
              dataKey="Skipped"
              stackId="a"
              fill="var(--color-status-chart-skipped)"
              radius={[0, 4, 4, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
