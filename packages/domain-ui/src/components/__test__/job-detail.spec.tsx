import type { JobLogEntry, LifecycleJobEvent } from '@repo/api-client';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiagnosticsApi } from '../../hooks/use-diagnostics-api';
import type { JobLogTail } from '../../hooks/use-job-log-tail';
import type { SolLogTail } from '../../hooks/use-sol-log-tail';
import { fakeDiagnosticsApi, renderWithDiagnostics } from '../../test/diagnostics-harness';

const { useJobLogTail, useSolLogTail, gates } = vi.hoisted(() => ({
  useJobLogTail: vi.fn(),
  useSolLogTail: vi.fn(),
  gates: { logs: true },
}));

vi.mock('../../hooks/use-job-log-tail', () => ({ useJobLogTail }));
vi.mock('../../hooks/use-sol-log-tail', () => ({ useSolLogTail }));
vi.mock('../serial-terminal', () => ({
  SerialTerminal: ({ entries, ariaLabel }: { entries: readonly JobLogEntry[]; ariaLabel: string }) => (
    <div role="log" aria-label={ariaLabel}>
      {entries.map((entry) => (
        <div key={entry.id}>{entry.message}</div>
      ))}
    </div>
  ),
}));
vi.mock('@repo/ui/components/select', () => ({
  Select: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SelectContent: () => null,
  SelectItem: () => null,
  SelectTrigger: () => null,
}));

import { JobDetail, type JobRef } from '../job-detail';
import { NO_JOB_LOG_ACCESS_MESSAGE } from '../job-log-viewer';
import { SERIAL_CONSOLE_UNAVAILABLE_MESSAGE } from '../job-output-pane';

const jobEvents = vi.fn<DiagnosticsApi['jobEvents']>();
const at = (seconds: number) => new Date(Date.UTC(2026, 9, 3, 12, 0, seconds)).toISOString();

const running: JobRef = {
  id: 'job-1',
  jobType: 'Provision',
  phase: 'RUNNING',
  createdAt: at(0),
  completedAt: null,
  error: null,
  inFlight: true,
};
const failed: JobRef = {
  ...running,
  phase: 'FAILED',
  completedAt: at(10),
  error: 'BMC did not answer',
  inFlight: false,
};

const event = (over: Partial<LifecycleJobEvent> = {}): LifecycleJobEvent => ({
  id: 'e',
  sagaName: 'provision',
  stepName: 'power_off',
  operation: 'Power off server',
  eventType: 'stage_changed',
  status: 'complete',
  result: null,
  error: null,
  attempt: 0,
  deadlineAtMs: null,
  warning: null,
  occurredAt: at(0),
  recordedAt: at(0),
  origin: 'bridge',
  ...over,
});

const FAILED_EVENTS = [
  event({ status: 'running', occurredAt: at(1), recordedAt: at(1) }),
  event({ occurredAt: at(2), recordedAt: at(2) }),
  event({
    stepName: 'set_boot_device',
    operation: 'Set boot device',
    status: 'running',
    occurredAt: at(4),
    recordedAt: at(4),
  }),
  event({
    stepName: 'set_boot_device',
    operation: 'Set boot device',
    status: 'failed',
    eventType: 'job_failed',
    error: 'BMC did not answer',
    occurredAt: at(6),
    recordedAt: at(6),
  }),
];

const logEntry = (id: string, seconds: number, message: string): JobLogEntry => ({
  id,
  timestamp: at(seconds),
  logLevel: 'info',
  message,
  appName: 'bridge-api',
  appClassName: '',
});

function tailOf(entries: JobLogEntry[]): JobLogTail {
  return {
    entries,
    isPending: false,
    isError: false,
    error: undefined,
    isForbidden: false,
    hasMore: false,
    isFetchingMore: false,
    loadMore: vi.fn(),
    isTailing: false,
    complete: false,
  };
}

function api(): DiagnosticsApi {
  return fakeDiagnosticsApi({
    jobEvents,
    gates: { isLoading: false, can: (gate) => gate !== 'job-logs.access' || gates.logs },
  });
}

function renderDetail(job: JobRef, deviceId: string | null, logs = true) {
  return renderWithDiagnostics(
    <JobDetail key={job.id} jobId={job.id} deviceId={deviceId} job={job} logs={logs} />,
    api(),
  );
}

afterEach(() => vi.useRealTimers());

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  gates.logs = true;
  jobEvents.mockResolvedValue({ data: [], meta: { truncated: false, cap: 500 } });
  useJobLogTail.mockReturnValue(
    tailOf([logEntry('l1', 1, 'power off sent'), logEntry('l2', 5, 'boot device refused')]),
  );
  const serial: SolLogTail = tailOf([logEntry('0', 3, 'iPXE 1.21.1')]);
  useSolLogTail.mockReturnValue(serial);
});

describe('JobDetail', () => {
  it('switches the output between the job log and the serial console without a tab strip and keeps both tails', async () => {
    renderDetail(running, 'dev-1');
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByText('power off sent')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Serial console/ }));
    expect(await screen.findByRole('log', { name: 'Serial console output' })).toHaveTextContent('iPXE 1.21.1');
    expect(useJobLogTail).toHaveBeenCalledWith('job-1', true);
    expect(useSolLogTail).toHaveBeenCalledWith('dev-1', 'job-1', true);
  });

  it('explains the missing serial console for a job without a device and never tails it', () => {
    renderDetail(running, null);
    fireEvent.click(screen.getByRole('button', { name: /Serial console/ }));
    expect(screen.getByText(SERIAL_CONSOLE_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(useSolLogTail).not.toHaveBeenCalled();
  });

  it('shows the access message once and no output switch without the job log permission', () => {
    gates.logs = false;
    renderDetail(running, 'dev-1');
    expect(screen.getAllByText(NO_JOB_LOG_ACCESS_MESSAGE)).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Output' })).not.toBeInTheDocument();
    expect(useSolLogTail).not.toHaveBeenCalled();
  });

  it('renders only the steps when logs are turned off', () => {
    renderDetail(running, 'dev-1', false);
    expect(screen.queryByRole('group', { name: 'Output' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Timeline' })).not.toBeInTheDocument();
    expect(useJobLogTail).not.toHaveBeenCalled();
  });

  it('links the failed step to its log lines, states the job error once, and clears the link', async () => {
    jobEvents.mockResolvedValue({ data: FAILED_EVENTS, meta: { truncated: false, cap: 500 } });
    const { container } = renderDetail(failed, 'dev-1');
    await waitFor(() =>
      expect(
        [...container.querySelectorAll('[data-linked="true"]')].map((row) => row.getAttribute('data-entry-id')),
      ).toEqual(['l2']),
    );
    expect(screen.getAllByText('BMC did not answer')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Show all lines' }));
    expect(container.querySelectorAll('[data-linked="true"]')).toHaveLength(0);
    expect(screen.getByText('Select a step to link its lines')).toBeInTheDocument();
  });

  it('keeps the timeline clock running between two steps of a running job', async () => {
    vi.useFakeTimers({ now: Date.parse(at(20)), toFake: ['Date'] });
    jobEvents.mockResolvedValue({
      data: [
        event({ status: 'running', occurredAt: at(1), recordedAt: at(1) }),
        event({ occurredAt: at(2), recordedAt: at(2) }),
      ],
      meta: { truncated: false, cap: 500 },
    });
    renderDetail(running, null);
    const timeline = await screen.findByRole('region', { name: 'Timeline' });
    expect(within(timeline).getByText(/^19s · select a bar/)).toBeInTheDocument();
    vi.setSystemTime(Date.parse(at(23)));
    expect(await within(timeline).findByText(/^22s · select a bar/, {}, { timeout: 2_000 })).toBeInTheDocument();
  });

  it('scrolls the steps in a positioned pane with the run header pinned', async () => {
    jobEvents.mockResolvedValue({ data: FAILED_EVENTS, meta: { truncated: false, cap: 500 } });
    renderWithDiagnostics(<JobDetail jobId={failed.id} deviceId={null} job={failed} fill />, api());
    const [pane] = await screen.findAllByRole('region', { name: 'Steps' });
    expect(pane).toHaveClass('relative', 'overflow-y-auto', '[&_[data-run-header]]:sticky');
  });

  it('links a step picked from the timeline overview', async () => {
    jobEvents.mockResolvedValue({ data: FAILED_EVENTS, meta: { truncated: false, cap: 500 } });
    const { container } = renderDetail(failed, 'dev-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Power off server, 1.0 s' }));
    await waitFor(() =>
      expect(
        [...container.querySelectorAll('[data-linked="true"]')].map((row) => row.getAttribute('data-entry-id')),
      ).toEqual(['l1']),
    );
  });

  it('docks the serial console below the split and undocks it', async () => {
    renderDetail(running, 'dev-1');
    fireEvent.click(screen.getByRole('button', { name: /Serial console/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Dock below/ }));
    expect(screen.getByRole('region', { name: 'Serial console' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Output' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Undock/ }));
    expect(screen.queryByRole('region', { name: 'Serial console' })).not.toBeInTheDocument();
  });

  it('keeps the serial view in lines when the console docks and undocks', async () => {
    renderDetail(running, 'dev-1');
    fireEvent.click(screen.getByRole('button', { name: /Serial console/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Lines' }));
    fireEvent.click(screen.getByRole('button', { name: /Dock below/ }));
    const dock = screen.getByRole('region', { name: 'Serial console' });
    expect(within(dock).getByRole('button', { name: 'Lines' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(dock).getByRole('button', { name: /Undock/ }));
    expect(screen.getByRole('button', { name: 'Lines' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('places a zone-less serial line on the timeline at its UTC time', async () => {
    jobEvents.mockResolvedValue({ data: FAILED_EVENTS, meta: { truncated: false, cap: 500 } });
    useSolLogTail.mockReturnValue(tailOf([{ ...logEntry('0', 3, 'iPXE 1.21.1'), timestamp: at(3).replace(/Z$/, '') }]));
    const { container } = renderDetail(failed, 'dev-1');
    await screen.findByRole('region', { name: 'Timeline' });
    expect(container.querySelectorAll('[data-serial-tick]')).toHaveLength(1);
  });

  it('caps a stored steps width so the output keeps room beside the steps', () => {
    localStorage.setItem('job-detail-steps-width', '900');
    renderDetail(running, 'dev-1');
    const handle = screen.getByRole('separator', { name: 'Resize steps and output' });
    expect(handle).toHaveAttribute('aria-valuemax', '560');
    expect(handle).toHaveAttribute('aria-valuenow', '560');
  });
});
