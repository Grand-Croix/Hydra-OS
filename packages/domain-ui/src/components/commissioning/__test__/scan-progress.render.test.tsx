import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CommissioningScanProgress, ScanSubnetState } from '@repo/api-client';
import { SCAN_FAILURE_REASON_LIST, scanFailureSpec } from '@repo/utils';

import type { ScanRun, ScanSummary } from '../model';
import { ScanProgress } from '../scan-progress';

const NOW = Date.parse('2026-09-22T14:10:00.000Z');
const SUBNET_A = '192.168.105.0/24';
const SUBNET_B = '10.9.0.0/24';

const run: ScanRun = {
  sessionId: 'session-1',
  subnets: [SUBNET_A, SUBNET_B],
  startedAt: new Date(NOW - 14_000).toISOString(),
};

const onRescanSubnet = vi.fn();
const onAbandon = vi.fn();

function subnetState(overrides: Partial<ScanSubnetState> & { subnet: string }): ScanSubnetState {
  return {
    status: 'queued',
    startedAtMs: NOW - 14_000,
    runningAtMs: null,
    deadlineAtMs: null,
    budgetMs: null,
    completedAtMs: null,
    hostsFound: null,
    knownDevices: null,
    newDevices: null,
    error: null,
    ...overrides,
  };
}

function failedState(subnet: string, reason: (typeof SCAN_FAILURE_REASON_LIST)[number], message: string) {
  return subnetState({ subnet, status: 'failed', error: { reason, message } });
}

function progressOf(...subnets: ScanSubnetState[]): CommissioningScanProgress {
  return {
    startedAtMs: NOW - 14_000,
    subnetsTotal: subnets.length,
    subnetsSettled: subnets.filter((s) => s.status === 'complete' || s.status === 'failed').length,
    subnets,
  };
}

function summaryOf(subnets: ScanSubnetState[], over: Partial<ScanSummary> = {}): ScanSummary {
  return {
    startedAt: new Date(NOW - 4_000).toISOString(),
    finishedAt: new Date(NOW).toISOString(),
    durationMs: 4_000,
    subnetsTotal: subnets.length,
    hostsTotal: 6,
    knownDevices: 4,
    newDevices: 2,
    subnets,
    ...over,
  };
}

function renderProgress(over: Partial<Parameters<typeof ScanProgress>[0]> = {}) {
  return render(
    <ScanProgress
      run={null}
      progress={null}
      summary={null}
      scanError={null}
      hasScannedRows
      onRescanSubnet={onRescanSubnet}
      onAbandon={onAbandon}
      {...over}
    />,
  );
}

function renderRunning(...subnets: ScanSubnetState[]) {
  return renderProgress({ run, progress: progressOf(...subnets) });
}

const visible = () => within(screen.getByRole('list', { name: 'Subnets' }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  onRescanSubnet.mockReset();
  onAbandon.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ScanProgress while a scan runs', () => {
  it('names the subnet count and the elapsed time', () => {
    renderRunning(subnetState({ subnet: SUBNET_A }), subnetState({ subnet: SUBNET_B }));

    expect(screen.getByRole('region', { name: 'Scan progress' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Scanning 2 subnets')).toBeInTheDocument();
    expect(screen.getByText('14s elapsed')).toBeInTheDocument();
  });

  it('shows a queued subnet waiting for the zone controller', () => {
    renderRunning(subnetState({ subnet: SUBNET_A }));

    expect(visible().getByText(SUBNET_A)).toBeInTheDocument();
    expect(visible().getByText('Queued · waiting for the zone controller')).toBeInTheDocument();
  });

  it('counts down to the deadline out of the budget while discovering', () => {
    renderRunning(
      subnetState({
        subnet: SUBNET_A,
        status: 'discovering',
        runningAtMs: NOW - 2_000,
        deadlineAtMs: NOW + 118_000,
        budgetMs: 120_000,
      }),
    );

    expect(visible().getByText('Discovering hosts')).toBeInTheDocument();
    expect(visible().getByText('1m 58s left')).toBeInTheDocument();
    expect(visible().getByText('of 2m 0s')).toBeInTheDocument();
  });

  it('shows how long a subnet has run when the zone controller published no deadline', () => {
    renderRunning(subnetState({ subnet: SUBNET_A, status: 'discovering', runningAtMs: NOW - 12_000 }));

    expect(visible().getByText('running for 12s')).toBeInTheDocument();
    expect(visible().queryByText(/left/)).not.toBeInTheDocument();
  });

  it('counts the hosts that answered on a complete subnet', () => {
    renderRunning(
      subnetState({ subnet: SUBNET_A, status: 'complete', hostsFound: 6 }),
      subnetState({ subnet: SUBNET_B, status: 'complete', hostsFound: 1 }),
    );

    expect(visible().getByText('6 hosts answered')).toBeInTheDocument();
    expect(visible().getByText('1 host answered')).toBeInTheDocument();
  });

  it('renders the selected subnets as queued placeholders when the hub sends no progress', () => {
    renderProgress({ run });

    expect(screen.getByText('Scanning 2 subnets')).toBeInTheDocument();
    expect(screen.getByText('14s elapsed')).toBeInTheDocument();
    expect(visible().getAllByText('Queued · waiting for the zone controller')).toHaveLength(2);
    expect(visible().getByText(SUBNET_A)).toBeInTheDocument();
    expect(visible().getByText(SUBNET_B)).toBeInTheDocument();
  });

  it('announces subnet states in a live region that holds no timer', () => {
    renderRunning(
      subnetState({ subnet: SUBNET_A, status: 'discovering', deadlineAtMs: NOW + 118_000, budgetMs: 120_000 }),
      subnetState({ subnet: SUBNET_B, status: 'complete', hostsFound: 3 }),
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent(`${SUBNET_A}: Discovering hosts`);
    expect(status).toHaveTextContent(`${SUBNET_B}: 3 hosts answered`);
    expect(status.querySelectorAll('time')).toHaveLength(0);
    expect(document.querySelectorAll('time').length).toBeGreaterThan(0);
  });
});

describe('ScanProgress failed subnets', () => {
  it.each(SCAN_FAILURE_REASON_LIST)(
    'explains a %s failure with its title, remedy and the zone controller text',
    (reason) => {
      const spec = scanFailureSpec(reason);
      renderRunning(failedState(SUBNET_B, reason, `zone controller said ${reason}`));

      expect(visible().getByText(spec.title)).toBeInTheDocument();
      expect(visible().getByText(spec.remedy)).toBeInTheDocument();
      expect(visible().getByText(`zone controller said ${reason}`)).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(`${SUBNET_B}: ${spec.title}`);
    },
  );

  it('waits for the running scan before a failed subnet can be rescanned', () => {
    renderRunning(
      subnetState({ subnet: SUBNET_A, status: 'discovering' }),
      failedState(SUBNET_B, 'nmap_failed', 'nmap scan failed: exit 1'),
    );

    expect(screen.getByRole('button', { name: `Rescan ${SUBNET_B}` })).toBeDisabled();
  });

  it('rescans one failed subnet from the summary', () => {
    renderProgress({
      summary: summaryOf([
        subnetState({ subnet: SUBNET_A, status: 'complete', hostsFound: 6 }),
        failedState(SUBNET_B, 'discovery_timeout', 'Host discovery timed out for 10.9.0.0/24'),
      ]),
    });

    const failed = within(screen.getByRole('list', { name: 'Failed subnets' }));
    expect(failed.getByText('Host discovery timed out')).toBeInTheDocument();
    expect(failed.getByText(scanFailureSpec('discovery_timeout').remedy)).toBeInTheDocument();
    expect(failed.getByText('Host discovery timed out for 10.9.0.0/24')).toBeInTheDocument();
    expect(failed.queryByText(SUBNET_A)).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: `Rescan ${SUBNET_B}` });
    expect(button).toBeEnabled();

    fireEvent.click(button);

    expect(onRescanSubnet).toHaveBeenCalledWith(SUBNET_B);
  });

  it('falls back to the unknown reason when a failed subnet carries no error', () => {
    renderProgress({ summary: summaryOf([subnetState({ subnet: SUBNET_B, status: 'failed' })]) });

    expect(screen.getByText(scanFailureSpec('unknown').title)).toBeInTheDocument();
    expect(screen.getByText(scanFailureSpec('unknown').remedy)).toBeInTheDocument();
  });
});

describe('ScanProgress stuck scan', () => {
  const overdue = (deadlineAtMs: number) =>
    subnetState({
      subnet: SUBNET_A,
      status: 'discovering',
      runningAtMs: deadlineAtMs - 120_000,
      deadlineAtMs,
      budgetMs: 120_000,
    });

  it('offers to start over once a subnet is 30 s past its deadline', () => {
    renderRunning(overdue(NOW - 31_000));

    expect(visible().getByText(/has not reported this subnet for/)).toBeInTheDocument();
    expect(visible().getByText('31s')).toBeInTheDocument();
    expect(screen.getByRole('status').querySelectorAll('time')).toHaveLength(0);
    expect(screen.getByText(/The zone controller may still finish the old scan/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));

    expect(onAbandon).toHaveBeenCalledTimes(1);
  });

  it('keeps waiting while the deadline is within the grace window', () => {
    renderRunning(overdue(NOW - 10_000));

    expect(screen.queryByRole('button', { name: 'Start over' })).not.toBeInTheDocument();
    expect(screen.queryByText(/has not reported this subnet/)).not.toBeInTheDocument();
  });
});

describe('ScanProgress scan error', () => {
  it('reports the error in place of the progress', () => {
    renderProgress({ run, scanError: 'unknown scan session' });

    expect(screen.getByRole('alert')).toHaveTextContent('Scan failed: unknown scan session');
    expect(screen.queryByRole('region', { name: 'Scan progress' })).not.toBeInTheDocument();
  });

  it('keeps the last summary under an error from a scan that could not start', () => {
    renderProgress({
      summary: summaryOf([subnetState({ subnet: SUBNET_A, status: 'complete', hostsFound: 6 })]),
      scanError: 'zone controller offline',
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Scan failed: zone controller offline');
    expect(screen.getByText(/^Scanned 1 subnet/)).toBeInTheDocument();
  });
});

describe('ScanProgress after a scan', () => {
  it('summarizes the scan in one line', () => {
    renderProgress({ summary: summaryOf([subnetState({ subnet: SUBNET_A, status: 'complete', hostsFound: 6 })]) });

    expect(screen.getByText(/^Scanned 1 subnet/)).toHaveTextContent(
      /^Scanned 1 subnet in 4s · 6 hosts answered · 2 new, 4 already registered · finished just now$/,
    );
    expect(screen.queryByRole('region', { name: 'Scan progress' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Failed subnets' })).not.toBeInTheDocument();
  });

  it('says how long ago the last scan finished', () => {
    const finishedAt = new Date(NOW - 10 * 60_000).toISOString();
    renderProgress({
      summary: summaryOf([subnetState({ subnet: SUBNET_A, status: 'complete', hostsFound: 6 })], { finishedAt }),
      hasScannedRows: false,
    });

    const time = screen.getByText('10 min ago');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('dateTime', finishedAt);
    expect(screen.getByText(/^Last scan: Scanned 1 subnet/)).toHaveTextContent(
      /^Last scan: Scanned 1 subnet in 4s · 6 hosts answered · 2 new, 4 already registered · finished 10 min ago$/,
    );
  });

  it('counts the failed subnets after the device counts', () => {
    renderProgress({
      summary: summaryOf(
        [
          subnetState({ subnet: SUBNET_A, status: 'complete', hostsFound: 6 }),
          failedState(SUBNET_B, 'bridge_failed', 'Network scan failed: plan aborted'),
        ],
        { durationMs: 125_000 },
      ),
    });

    expect(screen.getByText(/^Scanned 2 subnets/)).toHaveTextContent(
      /^Scanned 2 subnets in 2m 5s · 6 hosts answered · 2 new, 4 already registered · 1 subnet failed · finished just now$/,
    );
  });

  it('renders nothing before the first scan', () => {
    const { container } = renderProgress();

    expect(container).toBeEmptyDOMElement();
  });
});
