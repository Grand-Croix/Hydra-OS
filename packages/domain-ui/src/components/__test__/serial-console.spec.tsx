import type { JobLogEntry } from '@repo/api-client';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../serial-terminal', () => ({
  SerialTerminal: ({ entries, ariaLabel }: { entries: readonly JobLogEntry[]; ariaLabel: string }) => (
    <div role="log" aria-label={ariaLabel}>
      {entries.map((entry) => (
        <div key={entry.id}>{entry.message}</div>
      ))}
    </div>
  ),
}));

import type { LogFocus } from '../log-stream-view';
import { NO_SOL_LOG_MESSAGE, SERIAL_CAPTURE_ENDED, SerialConsole, type SerialTail } from '../serial-console';

const entries: JobLogEntry[] = [
  { id: '0', timestamp: '2026-10-03T12:00:01.000Z', logLevel: 'info', message: 'iPXE 1.21.1', appName: 'bridge-api', appClassName: '' },
  { id: '1', timestamp: '2026-10-03T12:00:09.000Z', logLevel: 'info', message: 'ubuntu login:', appName: 'bridge-api', appClassName: '' },
];

function tail(over: Partial<SerialTail> = {}): SerialTail {
  return {
    entries,
    isPending: false,
    isError: false,
    error: undefined,
    isForbidden: false,
    hasMore: false,
    isFetchingMore: false,
    loadMore: vi.fn(),
    isTailing: true,
    ...over,
  };
}

const bootScriptStep = (): LogFocus => ({
  label: 'Wait for the boot script fetch',
  windows: [{ fromMs: Date.parse('2026-10-03T12:00:08.000Z'), toMs: Date.parse('2026-10-03T12:00:10.000Z') }],
  live: false,
  onClear: vi.fn(),
});

const linkedIds = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-linked="true"]')].map((row) => row.getAttribute('data-entry-id'));

describe('SerialConsole', () => {
  it('renders the live terminal by default and says it follows the output', async () => {
    render(<SerialConsole tail={tail()} />);
    const log = await screen.findByRole('log', { name: 'Serial console output' });
    expect(within(log).getByText('ubuntu login:')).toBeInTheDocument();
    expect(screen.getByText('Following live output')).toBeInTheDocument();
    expect(screen.getByText('80 columns')).toBeInTheDocument();
  });

  it('says the capture ended and how long it is kept', async () => {
    render(<SerialConsole tail={tail({ isTailing: false })} />);
    expect(await screen.findByText(SERIAL_CAPTURE_ENDED)).toBeInTheDocument();
  });

  it('switches to timestamped lines that a linked step marks', () => {
    const { container } = render(<SerialConsole tail={tail({ isTailing: false })} focus={bootScriptStep()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Lines' }));
    expect(linkedIds(container)).toEqual(['1']);
  });

  it('names the linked step in live mode and opens its lines', () => {
    const { container } = render(<SerialConsole tail={tail({ isTailing: false })} focus={bootScriptStep()} />);
    expect(screen.getByText('Wait for the boot script fetch')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show its lines' }));
    expect(linkedIds(container)).toEqual(['1']);
  });

  it('follows a controlled mode and reports a switch', async () => {
    const onModeChange = vi.fn();
    const { container, rerender } = render(
      <SerialConsole tail={tail({ isTailing: false })} mode="lines" onModeChange={onModeChange} />,
    );
    expect(container.querySelectorAll('[data-entry-id]')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(onModeChange).toHaveBeenCalledWith('live');
    expect(container.querySelectorAll('[data-entry-id]')).toHaveLength(2);
    rerender(<SerialConsole tail={tail({ isTailing: false })} mode="live" onModeChange={onModeChange} />);
    const log = await screen.findByRole('log', { name: 'Serial console output' });
    expect(within(log).getByText('ubuntu login:')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-entry-id]')).toHaveLength(0);
  });

  it('loads more lines in live mode while the tail has more', () => {
    const loadMore = vi.fn();
    const { rerender } = render(<SerialConsole tail={tail({ isTailing: false, hasMore: true, loadMore })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(loadMore).toHaveBeenCalledTimes(1);
    rerender(<SerialConsole tail={tail({ isTailing: false, hasMore: true, isFetchingMore: true, loadMore })} />);
    expect(screen.getByRole('button', { name: 'Load more' })).toBeDisabled();
    rerender(<SerialConsole tail={tail({ isTailing: false })} />);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('places the actions at the end of its header', () => {
    render(<SerialConsole tail={tail()} actions={<button type="button">Dock below</button>} />);
    expect(screen.getByRole('button', { name: 'Dock below' })).toBeInTheDocument();
  });

  it('names the 24-hour window when a finished capture stored no line, and waits while tailing', () => {
    const { unmount } = render(<SerialConsole tail={tail({ entries: [], isTailing: false })} />);
    expect(screen.getByText(NO_SOL_LOG_MESSAGE)).toBeInTheDocument();
    unmount();
    render(<SerialConsole tail={tail({ entries: [] })} />);
    expect(screen.getByText('Waiting for console output.')).toBeInTheDocument();
  });

  it('says the given not-found message when a finished capture stored no line, in both modes', () => {
    const { unmount } = render(
      <SerialConsole tail={tail({ entries: [], isTailing: false })} notFoundMessage="No console output was kept." />,
    );
    expect(screen.getByText('No console output was kept.')).toBeInTheDocument();
    unmount();
    render(
      <SerialConsole
        tail={tail({ entries: [], isTailing: false })}
        mode="lines"
        notFoundMessage="No console output was kept."
      />,
    );
    expect(screen.getByText('No console output was kept.')).toBeInTheDocument();
  });

  it('reads a missing list as no stored output, a refusal as no access and anything else as a failure', () => {
    const { unmount } = render(<SerialConsole tail={tail({ isError: true, error: { status: 404 } })} />);
    expect(screen.getByText(NO_SOL_LOG_MESSAGE)).toBeInTheDocument();
    unmount();
    const forbidden = render(<SerialConsole tail={tail({ isError: true, isForbidden: true, error: { status: 403 } })} />);
    expect(screen.getByText('You do not have access to job logs.')).toBeInTheDocument();
    forbidden.unmount();
    render(<SerialConsole tail={tail({ isError: true, error: { status: 500 } })} />);
    expect(screen.getByText('Failed to load serial console output.')).toBeInTheDocument();
  });
});
