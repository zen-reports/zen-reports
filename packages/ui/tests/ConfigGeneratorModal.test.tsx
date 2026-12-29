import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ConfigGeneratorModal } from '../src/components/layout/ConfigGeneratorModal';

describe('ConfigGeneratorModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<ConfigGeneratorModal isOpen={false} onClose={() => {}} />);

    expect(container.firstChild).toBeNull();
  });

  it('renders config generator modal when open and allows switching runner', () => {
    const onClose = vi.fn();
    render(
      <ConfigGeneratorModal
        isOpen
        onClose={onClose}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
        configSource="run"
      />
    );

    expect(screen.getByText(/Config Generator/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('./zen-report')).toBeInTheDocument();
    expect(screen.getByText('Run configuration')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Close modal'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('switches config format tabs, updates inputs, and copies config', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /JavaScript \(\.js\)/i }));

    const outputInput = screen.getByDisplayValue('./zen-report');
    fireEvent.change(outputInput, { target: { value: './custom-report' } });
    expect(outputInput).toHaveValue('./custom-report');

    const copyBtn = screen.getByRole('button', { name: /Copy/i });
    fireEvent.click(copyBtn);
    expect(navigator.clipboard.writeText).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: /Copied/i })).toBeInTheDocument();
  });
  it('emits the testEnvironment option in the generated config', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
          testEnvironment: 'staging',
        }}
      />
    );

    expect(screen.getByDisplayValue('staging')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Copy/i }));
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("testEnvironment: 'staging'")
    );
  });
  it('emits process.env references when remote history mode is selected', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'History recording mode' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remote Zen Server / Team Hosting' }));

    expect(screen.getByText(/Server URL:/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('frontend-e2e')).toBeInTheDocument();
    expect(
      screen.queryByText(/Local history is recorded to a SQLite database/i)
    ).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Copy/i }));
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining('serverUrl: process.env.ZEN_SERVER_URL')
    );
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining('projectId: process.env.ZEN_PROJECT_ID')
    );
  });

  it('shows a (Not configured) hint when testEnvironment is empty', () => {
    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    expect(screen.getByText('(Not configured)')).toBeInTheDocument();
  });

  it('defaults singleSummaryFile to false when omitted from activeConfig', () => {
    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    const checkbox = screen.getByRole('checkbox', { name: /Standalone summary\.html/i });
    expect(checkbox).not.toBeChecked();
  });

  it('hides the (Not configured) hint when testEnvironment is set', () => {
    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
          testEnvironment: 'staging',
        }}
      />
    );

    expect(screen.queryByText('(Not configured)')).not.toBeInTheDocument();
  });

  it('closes the open dropdown on the first Escape and the modal on the second', () => {
    const onClose = vi.fn();
    render(
      <ConfigGeneratorModal
        isOpen
        onClose={onClose}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Theme' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('maps explicit local history config to customizable mode with settings accessible', () => {
    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
          history: { mode: 'local', dbFilename: 'custom.db', windowSize: 25, maxRuns: 500 },
        }}
      />
    );

    expect(screen.getByRole('button', { name: 'History recording mode' })).toHaveTextContent(
      'Local SQLite (customizable)'
    );
    expect(screen.getByRole('button', { name: /Advanced History Settings/i })).toBeInTheDocument();
  });

  it('seeds and emits local history.projectId and escapes special characters', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
          history: { mode: 'local', projectId: "team's-app" },
        }}
      />
    );

    expect(screen.getByRole('button', { name: 'History recording mode' })).toHaveTextContent(
      'Local SQLite (customizable)'
    );
    fireEvent.click(screen.getByRole('button', { name: /Advanced History Settings/i }));
    const projectInput = screen.getByLabelText(/Project ID \(Optional\)/i);
    expect(projectInput).toHaveValue("team's-app");

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Copy/i }));
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("projectId: 'team\\'s-app'")
    );

    fireEvent.change(projectInput, { target: { value: 'renamed-app' } });
    expect(screen.getByText(/1 setting modified/i)).toBeInTheDocument();
  });

  it('adds local history.projectId from default mode and escapes dbFilename', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'History recording mode' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Local SQLite (customizable)' }));
    fireEvent.click(screen.getByRole('button', { name: /Advanced History Settings/i }));

    fireEvent.change(screen.getByLabelText(/Project ID \(Optional\)/i), {
      target: { value: 'fresh-proj' },
    });
    fireEvent.change(screen.getByPlaceholderText('history.db'), {
      target: { value: "team's.db" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Copy/i }));
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("projectId: 'fresh-proj'")
    );
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("dbFilename: 'team\\'s.db'")
    );
  });

  it('shows the local SQLite note only for local history modes', () => {
    render(
      <ConfigGeneratorModal
        isOpen
        onClose={() => {}}
        runner="playwright"
        activeConfig={{
          outputDir: './zen-report',
          projectName: 'My App',
        }}
      />
    );

    const notePattern = /Local history is recorded to a SQLite database/i;
    expect(screen.getByText(notePattern)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'History recording mode' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Local SQLite (customizable)' }));
    expect(screen.getByText(notePattern)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'History recording mode' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Disabled (Single-run only)' }));
    expect(screen.queryByText(notePattern)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'History recording mode' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remote Zen Server / Team Hosting' }));
    expect(screen.queryByText(notePattern)).not.toBeInTheDocument();
  });
});
