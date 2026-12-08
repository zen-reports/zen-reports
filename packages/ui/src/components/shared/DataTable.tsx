import { downloadCsv, type CsvColumn, type CsvRowValue } from '@zen-reports/zen-core/browser';

export interface ColumnDef<T> {
  key: string;
  header: React.ReactNode;
  headerLabel?: string;
  align?: 'left' | 'right' | 'center';
  className?: string;
  headerClassName?: string;
  cell: (item: T, index: number) => React.ReactNode;
  csvValue?: (item: T, index: number) => CsvRowValue;
}

/**
 * Converts table data columns into CSV format and triggers a browser file download.
 *
 * @param exportFilename - Output CSV filename or function returning the filename.
 * @param data - Array of table records.
 * @param columns - Table column definitions.
 */
export function exportColumnsToCsv<T>(
  exportFilename: string | (() => string),
  data: T[],
  columns: ColumnDef<T>[]
) {
  const resolvedFilename = typeof exportFilename === 'function' ? exportFilename() : exportFilename;
  if (!resolvedFilename || data.length === 0) return;
  const csvCols: CsvColumn<T>[] = columns.map((col) => ({
    header: col.headerLabel ?? (typeof col.header === 'string' ? col.header : col.key),
    getValue: (item, idx) => {
      if (col.csvValue) return col.csvValue(item, idx);
      const val = (item as Record<string, unknown>)[col.key];
      if (
        typeof val === 'string' ||
        typeof val === 'number' ||
        typeof val === 'boolean' ||
        val === null ||
        val === undefined
      ) {
        return val;
      }
      return '';
    },
  }));
  downloadCsv(resolvedFilename, data, csvCols);
}

/**
 * Shared CSV export trigger button for data tables and metrics views.
 */
export function ExportCsvButton({
  onClick,
  count,
  title,
  className = '',
  disabled = false,
}: {
  onClick: () => void;
  count?: number;
  title?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface-100 px-2.5 py-1.5 text-xs font-semibold text-text-body-mid shadow-xs transition-all hover:border-accent-blue hover:text-accent-blue disabled:cursor-not-allowed disabled:opacity-50 dark:border-border-default dark:bg-surface-100 dark:text-text-body-mid dark:hover:border-accent-blue dark:hover:text-accent-blue ${className}`}
      title={title ?? (count != null ? `Export ${count} record(s) to CSV` : 'Export to CSV')}
    >
      <svg
        className="size-3.5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3"
        />
      </svg>
      <span>Export CSV</span>
    </button>
  );
}

interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T>[];
  getRowKey: (item: T, index: number) => string;
  getRowClassName?: (item: T, index: number) => string;
  onRowMouseEnter?: (item: T, index: number) => void;
  onRowMouseLeave?: (item: T, index: number) => void;
  emptyMessage?: React.ReactNode;
  className?: string;
  compact?: boolean;
  exportFilename?: string | (() => string);
  fullData?: T[];
  hideExportButton?: boolean;
}

export function DataTable<T>({
  data,
  columns,
  getRowKey,
  getRowClassName,
  onRowMouseEnter,
  onRowMouseLeave,
  emptyMessage,
  className = '',
  compact = false,
  exportFilename,
  fullData,
  hideExportButton = false,
}: DataTableProps<T>) {
  const exportData = fullData ?? data;

  const handleExportCsv = () => {
    if (!exportFilename) return;
    exportColumnsToCsv(exportFilename, exportData, columns);
  };

  if (data.length === 0 && emptyMessage) {
    return <>{emptyMessage}</>;
  }

  const thBase = compact
    ? 'px-2 py-2.5 font-bold text-text-ink dark:text-text-on-primary'
    : 'px-3 py-3 font-bold text-text-ink dark:text-text-on-primary';

  return (
    <div className={`space-y-2 ${className}`}>
      {!hideExportButton && exportFilename && exportData.length > 0 && (
        <div className="flex justify-end">
          <ExportCsvButton onClick={handleExportCsv} count={exportData.length} />
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b-2 border-border-default bg-surface-100/50 dark:bg-surface-100/30">
              {columns.map((col) => {
                const alignClass =
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                      ? 'text-center'
                      : 'text-left';
                return (
                  <th
                    key={col.key}
                    className={`${thBase} ${alignClass} ${col.headerClassName || ''}`}
                  >
                    {col.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {data.map((item, index) => {
              const rowCustomClass = getRowClassName ? getRowClassName(item, index) : '';
              return (
                <tr
                  key={getRowKey(item, index)}
                  onMouseEnter={() => onRowMouseEnter?.(item, index)}
                  onMouseLeave={() => onRowMouseLeave?.(item, index)}
                  className={`border-b border-border-default transition-colors hover:bg-surface-100/60 dark:hover:bg-surface-200/40 ${rowCustomClass}`}
                >
                  {columns.map((col) => {
                    const alignClass =
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                    const cellBase = compact
                      ? 'px-2 py-2.5 text-text-ink dark:text-text-on-primary tabular-nums'
                      : 'px-3 py-3 text-text-ink dark:text-text-on-primary tabular-nums';

                    return (
                      <td
                        key={col.key}
                        className={`${cellBase} ${alignClass} ${col.className || ''}`}
                      >
                        {col.cell(item, index)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
