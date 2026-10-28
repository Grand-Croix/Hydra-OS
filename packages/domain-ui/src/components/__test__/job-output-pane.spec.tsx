import type { JobLogEntry } from '@repo/api-client';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { fakeDiagnosticsApi, renderWithDiagnostics } from '../../test/diagnostics-harness';

vi.mock('../../hooks/use-job-log-tail', () => ({
  useJobLogTail: () => ({
    entries: [],
    isPending: false,
    isError: false,
    error: undefined,
    isForbidden: false,
    hasMore: false,
    isFetchingMore: false,
    loadMore: vi.fn(),
    isTailing: true,
    complete: false,
  }),
}));
vi.mock('../serial-terminal', () => ({
  SerialTerminal: ({ ariaLabel }: { ariaLabel: string }) => <div role="log" aria-label={ariaLabel} />,
}));

import { JobOutputPane } from '../job-output-pane';
import type { SerialTail } from '../serial-console';

const line: JobLogEntry = {
  id: '0',
  timestamp: '2026-10-03T12:00:01.000Z',
  logLevel: 'info',
  message: 'iPXE',
  appName: 'bridge-api',
  appClassName: '',
};

const serialTail = (entries: JobLogEntry[]): SerialTail => ({
  entries,
  isPending: false,
  isError: false,
  error: undefined,
  isForbidden: false,
  hasMore: false,
  isFetchingMore: false,
  loadMore: vi.fn(),
  isTailing: true,
});

describe('JobOutputPane', () => {
  it('marks serial output the viewer has not seen and clears the mark once the console shows', () => {
    renderWithDiagnostics(
      <JobOutputPane
        jobId="job-1"
        inFlight
        fill={false}
        logsAllowed
        serialTail={serialTail([line])}
        serialMode="live"
        onSerialModeChange={vi.fn()}
        docked={false}
        onDock={vi.fn()}
      />,
      fakeDiagnosticsApi(),
    );
    expect(screen.getByRole('img', { name: 'new output' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Serial console/ }));
    expect(screen.queryByRole('img', { name: 'new output' })).not.toBeInTheDocument();
  });

  it('keeps the mark off after the viewer saw the console and went back to the job log', () => {
    renderWithDiagnostics(
      <JobOutputPane
        jobId="job-1"
        inFlight
        fill={false}
        logsAllowed
        serialTail={serialTail([line])}
        serialMode="live"
        onSerialModeChange={vi.fn()}
        docked={false}
        onDock={vi.fn()}
      />,
      fakeDiagnosticsApi(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Serial console/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Job log/ }));
    expect(screen.queryByRole('img', { name: 'new output' })).not.toBeInTheDocument();
  });

  it('labels the job log alone while the console is docked', () => {
    renderWithDiagnostics(
      <JobOutputPane
        jobId="job-1"
        inFlight
        fill={false}
        logsAllowed
        serialTail={serialTail([line])}
        serialMode="live"
        onSerialModeChange={vi.fn()}
        docked
        onDock={vi.fn()}
      />,
      fakeDiagnosticsApi(),
    );
    expect(screen.queryByRole('group', { name: 'Output' })).not.toBeInTheDocument();
    expect(screen.getByText('Job log')).toBeInTheDocument();
  });
});
