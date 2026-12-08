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
import { computeProjectStats, collectAllCases } from '@zen-reports/zen-core/browser';
import type { ResultSummary, TestSuite } from '@zen-reports/zen-core/browser';
import LearnMoreButton from '@/components/shared/LearnMoreButton';
import { TEST_STATUS_COLOR_MAP } from '@zen-reports/zen-core/browser';

const colorMap = TEST_STATUS_COLOR_MAP;

const LegendFormatter = (value: string) => {
  return (
    <span style={{ color: 'var(--color-text-ink)', fontSize: '12px', fontWeight: 500 }}>
      {value}
    </span>
  );
};

const renderProjectSummaryTooltip = (props: TooltipContentProps) => {
  const { active, payload, label } = props;
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="p-2.5 text-text-ink dark:text-text-on-primary">
      <div className="mb-1.5 border-b border-border-default pb-1 text-xs font-bold">{label}</div>
      <div className="space-y-1 text-xs">
        {payload.map((entry) => {
          const val = Number(entry.value);
          if (val <= 0) return null;
          const seriesColor = colorMap[String(entry.name)] || entry.color;
          return (
            <div
              key={String(entry.name)}
              className="flex items-center justify-between gap-4 font-medium"
            >
              <span className="flex items-center gap-1.5 text-text-ink dark:text-text-on-primary">
                <span className="size-2 rounded-full" style={{ backgroundColor: seriesColor }} />
                {entry.name}:
              </span>
              <span className="font-bold text-text-ink tabular-nums dark:text-text-on-primary">
                {val}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export interface ProjectBarChartsProps {
  summary?: ResultSummary;
  suites: TestSuite[];
  title?: string;
  onOpenGuide: () => void;
}

interface ChartDataItem {
  name: string;
  Passed: number;
  Flaky: number;
  Failed: number;
  Interrupted: number;
  Skipped: number;
  'Timed Out': number;
}

export default function ProjectBarCharts({
  suites,
  title = 'Projects Summary',
  onOpenGuide,
}: ProjectBarChartsProps) {
  const allCases = collectAllCases(suites);
  const projectStats = computeProjectStats(allCases);

  const maxLen = projectStats.reduce((max, p) => Math.max(max, p.name.length), 0);
  const yAxisWidth = Math.max(80, Math.min(240, maxLen * 8 + 24));

  const data: ChartDataItem[] = projectStats.map((project) => ({
    name: project.name,
    Passed: project.passed,
    Flaky: project.flakyCount,
    Failed: project.failed,
    Interrupted: project.interrupted,
    Skipped: project.skipped,
    'Timed Out': project.timedOut,
  }));

  const chartHeight = Math.max(300, projectStats.length * 40 + 80);

  return (
    <div className="flex flex-col justify-between rounded-md border border-border-default bg-surface-50 p-5 shadow-xs">
      <div className="mb-3">
        <div className="flex items-center gap-2.5">
          <h3 className="text-lg font-semibold text-text-ink dark:text-text-on-primary">{title}</h3>
          <LearnMoreButton onClick={onOpenGuide} />
        </div>
        <p className="mt-0.5 text-xs text-text-body-mid dark:text-text-muted">
          Stacked status breakdown across project profiles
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
            margin={{ top: 5, right: 15, left: 10, bottom: 5 }}
            barSize={18}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--color-border-chart)"
              horizontal={false}
            />
            <XAxis
              type="number"
              fontSize={12}
              tick={{ fill: 'var(--color-text-muted)' }}
              allowDecimals={false}
            />
            <YAxis
              type="category"
              dataKey="name"
              fontSize={12}
              width={yAxisWidth}
              tick={{ fill: 'var(--color-text-muted)' }}
              tickFormatter={(val: string) =>
                val.length === maxLen && maxLen > 0 ? `\u00A0${val}` : val
              }
            />
            <Tooltip
              content={renderProjectSummaryTooltip}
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
              dataKey="Passed"
              stackId="status"
              fill="var(--color-status-chart-passed)"
              radius={[0, 0, 0, 0]}
            />
            <Bar
              dataKey="Flaky"
              stackId="status"
              fill="var(--color-status-chart-flaky)"
              radius={[0, 0, 0, 0]}
            />
            <Bar
              dataKey="Failed"
              stackId="status"
              fill="var(--color-status-chart-failed)"
              radius={[0, 0, 0, 0]}
            />
            <Bar
              dataKey="Timed Out"
              stackId="status"
              fill="var(--color-status-chart-timed-out)"
              radius={[0, 0, 0, 0]}
            />
            <Bar
              dataKey="Interrupted"
              stackId="status"
              fill="var(--color-status-chart-interrupted)"
              radius={[0, 0, 0, 0]}
            />
            <Bar
              dataKey="Skipped"
              stackId="status"
              fill="var(--color-status-chart-skipped)"
              radius={[0, 4, 4, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
