import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DataTable, ExportCsvButton, type ColumnDef } from '../src/components/shared/DataTable';

const downloadCsv = vi.hoisted(() => vi.fn());

// DataTable imports downloadCsv from the browser entry, so the mock must target that specifier;
// mocking '@zen-reports/zen-core' leaves the real implementation in place and the spy unused.
vi.mock('@zen-reports/zen-core/browser', () => ({
  downloadCsv,
}));

interface Row {
  name: string;
  duration: number;
}

const columns: ColumnDef<Row>[] = [
  { key: 'name', header: 'Name', cell: (row) => row.name },
  { key: 'duration', header: 'Duration', align: 'right', cell: (row) => `${row.duration}s` },
];

const rows: Row[] = [
  { name: 'login', duration: 1.2 },
  { name: 'checkout', duration: 3.4 },
];

describe('DataTable', () => {
  beforeEach(() => {
    downloadCsv.mockClear();
  });

  it('renders headers and one row per data item', () => {
    render(<DataTable data={rows} columns={columns} getRowKey={(row) => row.name} />);

    expect(screen.getByText('Name')).toBeInTheDocument();
    expect(screen.getByText('Duration')).toBeInTheDocument();
    expect(screen.getByText('login')).toBeInTheDocument();
    expect(screen.getByText('3.4s')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('applies the column alignment to header and cells', () => {
    render(<DataTable data={rows} columns={columns} getRowKey={(row) => row.name} />);

    expect(screen.getByText('Duration').className).toContain('text-right');
    expect(screen.getByText('1.2s').className).toContain('text-right');
  });

  it('shows the empty message instead of the table when data is empty', () => {
    render(
      <DataTable
        data={[]}
        columns={columns}
        getRowKey={() => 'none'}
        emptyMessage={<p>No rows to display</p>}
      />
    );

    expect(screen.getByText('No rows to display')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows an export button and exports the full dataset via downloadCsv', () => {
    render(
      <DataTable
        data={rows}
        columns={columns}
        getRowKey={(row) => row.name}
        exportFilename="rows.csv"
        fullData={[...rows, { name: 'hidden', duration: 9.9 }]}
      />
    );

    const button = screen.getByRole('button', { name: 'Export CSV' });
    expect(button.title).toBe('Export 3 record(s) to CSV');
    fireEvent.click(button);
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    expect(downloadCsv.mock.calls[0][0]).toBe('rows.csv');
    expect(downloadCsv.mock.calls[0][1]).toHaveLength(3);
  });

  it('hides the export button when hideExportButton is set or data is empty', () => {
    const hidden = render(
      <DataTable
        data={rows}
        columns={columns}
        getRowKey={(row) => row.name}
        exportFilename="rows.csv"
        hideExportButton
      />
    );
    expect(hidden.container.querySelector('button')).toBeNull();

    const empty = render(
      <DataTable data={[]} columns={columns} getRowKey={() => 'none'} exportFilename="rows.csv" />
    );
    expect(empty.container.querySelector('button')).toBeNull();
  });
});

describe('ExportCsvButton', () => {
  it('calls onClick and surfaces the record count in the tooltip', () => {
    const onClick = vi.fn();
    render(<ExportCsvButton onClick={onClick} count={42} />);

    const button = screen.getByRole('button', { name: 'Export CSV' });
    expect(button.title).toBe('Export 42 record(s) to CSV');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('disables the button when requested', () => {
    render(<ExportCsvButton onClick={() => {}} disabled />);

    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });
});
