import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  CommissioningScanPollResponse,
  CommissioningScanProgress,
  ScannedDevice,
  ScanSubnetState,
} from '@repo/api-client';

const ZONE = 'zone-1';
const RUN_KEY = `commissioning:scan-run:${ZONE}`;
const SUMMARY_KEY = `commissioning:scan-summary:${ZONE}`;
const SCANNED_KEY = `commissioning:scanned:${ZONE}`;
const SCANNED_AT_KEY = `commissioning:scanned-at:${ZONE}`;
const WARNING_KEY = `commissioning:warning:${ZONE}`;
const SUBNET_A = '192.168.105.0/24';
const SUBNET_B = '10.9.0.0/24';

type PollOptions = { enabled: boolean; queryData: { params: { zoneId: string; sessionId: string } } };
type PollState = { data?: { status: number; body: CommissioningScanPollResponse }; isError: boolean; error: unknown };

const mutateAsync = vi.fn();
const setDevices = vi.fn<(update: (current: ScannedDevice[]) => ScannedDevice[]) => void>();
let pollOptions: PollOptions | null = null;
let poll: PollState = { isError: false, error: null };

vi.mock('~/lib/api', () => ({
  tsr: {
    scanZoneManagementSubnets: { useMutation: () => ({ mutateAsync, isPending: false }) },
    pollCommissioningScan: {
      useQuery: (options: PollOptions) => {
        pollOptions = options;
        return poll;
      },
    },
  },
}));

import { useScan } from '../use-scan';

function device(bmcIp: string): ScannedDevice {
  return {
    id: null,
    bmcMac: `AA:00:00:00:00:${bmcIp.split('.')[3]?.padStart(2, '0') ?? '00'}`,
    bmcIp,
    nicMac: '',
    nicIp: '',
    hasIpmi: true,
    hasRedfish: false,
    serial: '',
    boardSerial: '',
    chassisSerial: '',
    manufacturer: '',
    enriched: false,
    enrichmentRead: 'ok',
    commissioningStatus: 'Detected',
  };
}

function subnetState(overrides: Partial<ScanSubnetState> & { subnet: string }): ScanSubnetState {
  return {
    status: 'complete',
    startedAtMs: null,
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

function pending(progress?: CommissioningScanProgress): PollState {
  return { isError: false, error: null, data: { status: 200, body: { status: 'pending', progress } } };
}

function complete(result: {
  devices: ScannedDevice[];
  subnets: ScanSubnetState[];
  hostsTotal?: number;
  knownDevices?: number;
}): PollState {
  const failed = result.subnets.filter((s) => s.status === 'failed');
  return {
    isError: false,
    error: null,
    data: {
      status: 200,
      body: {
        status: 'complete',
        result: {
          devices: result.devices,
          total: result.devices.length,
          hostsTotal: result.hostsTotal ?? 0,
          knownDevices: result.knownDevices ?? 0,
          partial: failed.length > 0,
          subnetsTotal: result.subnets.length,
          subnetsFailed: failed.length,
          failedSubnets: failed.map((s) => ({ subnet: s.subnet, error: s.error?.message ?? 'scan failed' })),
          subnets: result.subnets,
        },
      },
    },
  };
}

function renderScan() {
  return renderHook(() =>
    useScan({
      zoneId: ZONE,
      warningKey: WARNING_KEY,
      scannedKey: SCANNED_KEY,
      scannedAtKey: SCANNED_AT_KEY,
      setDevices,
    }),
  );
}

async function startScan(result: ReturnType<typeof renderScan>['result'], subnets = [SUBNET_A]) {
  mutateAsync.mockResolvedValueOnce({ status: 200, body: { sessionId: 'session-1', subnets } });
  await act(async () => {
    result.current.runScan({ subnets });
  });
}

function stored(storage: Storage, key: string): unknown {
  return JSON.parse(storage.getItem(key) ?? 'null');
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  mutateAsync.mockReset();
  setDevices.mockReset();
  pollOptions = null;
  poll = { isError: false, error: null };
});

describe('useScan', () => {
  it('keeps the session and its subnets as the run and polls that session', async () => {
    const { result } = renderScan();

    await startScan(result);

    expect(result.current.run).toEqual({ sessionId: 'session-1', subnets: [SUBNET_A], startedAt: expect.any(String) });
    expect(result.current.scanInProgress).toBe(true);
    expect(result.current.scanDone).toBe(false);
    expect(pollOptions?.enabled).toBe(true);
    expect(pollOptions?.queryData.params.sessionId).toBe('session-1');
    expect(stored(window.sessionStorage, RUN_KEY)).toEqual(result.current.run);
  });

  it('exposes the per-subnet progress while the session is pending', async () => {
    const { result, rerender } = renderScan();
    await startScan(result);
    const progress: CommissioningScanProgress = {
      startedAtMs: 1,
      subnetsTotal: 1,
      subnetsSettled: 0,
      subnets: [subnetState({ subnet: SUBNET_A, status: 'discovering' })],
    };

    poll = pending(progress);
    rerender();

    expect(result.current.progress).toEqual(progress);
    expect(result.current.scanInProgress).toBe(true);
  });

  it('leaves progress null when a pending poll carries none', async () => {
    const { result, rerender } = renderScan();
    await startScan(result);

    poll = pending();
    rerender();

    expect(result.current.progress).toBeNull();
    expect(result.current.run).not.toBeNull();
    expect(result.current.scanInProgress).toBe(true);
  });

  it('replaces only the devices in the scanned subnets, writes the summary and clears the run', async () => {
    const { result, rerender } = renderScan();
    await startScan(result);
    const scanned = subnetState({ subnet: SUBNET_A, hostsFound: 6, knownDevices: 4, newDevices: 1 });

    poll = complete({ devices: [device('192.168.105.40')], subnets: [scanned], hostsTotal: 6, knownDevices: 4 });
    rerender();

    expect(setDevices).toHaveBeenCalledTimes(1);
    const [update] = setDevices.mock.calls[0] ?? [];
    expect(update?.([device('192.168.105.10'), device('10.9.0.10')])).toEqual([
      device('10.9.0.10'),
      device('192.168.105.40'),
    ]);
    expect(result.current.run).toBeNull();
    expect(result.current.progress).toBeNull();
    expect(result.current.scanDone).toBe(true);
    expect(result.current.scanInProgress).toBe(false);
    expect(result.current.scanWarning).toBeNull();
    expect(result.current.summary).toEqual({
      startedAt: expect.any(String),
      finishedAt: expect.any(String),
      durationMs: expect.any(Number),
      subnetsTotal: 1,
      hostsTotal: 6,
      knownDevices: 4,
      newDevices: 1,
      subnets: [scanned],
    });
    expect(result.current.scannedAt).toBe(result.current.summary?.finishedAt);
    expect(stored(window.localStorage, SUMMARY_KEY)).toEqual(result.current.summary);
    expect(stored(window.localStorage, SCANNED_AT_KEY)).toBe(result.current.scannedAt);
    expect(stored(window.localStorage, SCANNED_KEY)).toBe(true);
    expect(stored(window.sessionStorage, RUN_KEY)).toBeNull();
    expect(pollOptions?.enabled).toBe(false);
  });

  it('derives the partial warning from the failed subnets', async () => {
    const { result, rerender } = renderScan();
    await startScan(result, [SUBNET_A, SUBNET_B]);
    const failed = subnetState({
      subnet: SUBNET_B,
      status: 'failed',
      error: { reason: 'discovery_timeout', message: 'Host discovery timed out for 10.9.0.0/24' },
    });

    poll = complete({ devices: [], subnets: [subnetState({ subnet: SUBNET_A, hostsFound: 0 }), failed] });
    rerender();

    expect(result.current.scanWarning).toBe(
      [
        'Partial scan: 1 of 2 subnets failed — devices on those subnets are not listed. Rescan to retry.',
        'Scan of 10.9.0.0/24 failed: Host discovery timed out for 10.9.0.0/24',
      ].join('\n'),
    );
    expect(stored(window.localStorage, WARNING_KEY)).toEqual({
      subnetsTotal: 2,
      failedSubnets: [{ subnet: SUBNET_B, error: 'Host discovery timed out for 10.9.0.0/24' }],
    });
  });

  it('sets scanError when the scan cannot start', async () => {
    const { result } = renderScan();
    mutateAsync.mockRejectedValueOnce(new Error('bridge offline'));

    await act(async () => {
      result.current.runScan({ subnets: [SUBNET_A] });
    });

    expect(result.current.scanError).toBe('bridge offline');
    expect(result.current.run).toBeNull();
    expect(result.current.scanInProgress).toBe(false);
  });

  it('stops polling an abandoned run', async () => {
    const { result } = renderScan();
    await startScan(result);

    act(() => {
      result.current.abandonScan();
    });

    expect(result.current.run).toBeNull();
    expect(result.current.progress).toBeNull();
    expect(result.current.scanInProgress).toBe(false);
    expect(result.current.scanDone).toBe(false);
    expect(pollOptions?.enabled).toBe(false);
    expect(stored(window.sessionStorage, RUN_KEY)).toBeNull();
  });

  it('rescans one subnet with a single-subnet body', async () => {
    const { result } = renderScan();
    mutateAsync.mockResolvedValueOnce({ status: 200, body: { sessionId: 'session-2', subnets: [SUBNET_B] } });

    await act(async () => {
      result.current.rescanSubnet(SUBNET_B);
    });

    expect(mutateAsync).toHaveBeenCalledWith({ params: { zoneId: ZONE }, body: { subnets: [SUBNET_B] } });
    expect(result.current.run).toEqual({ sessionId: 'session-2', subnets: [SUBNET_B], startedAt: expect.any(String) });
    expect(result.current.scanInProgress).toBe(true);
  });

  it('resumes a stored run on mount and treats the scan as unfinished', () => {
    window.sessionStorage.setItem(
      RUN_KEY,
      JSON.stringify({ sessionId: 'session-9', subnets: [SUBNET_B], startedAt: '2026-09-22T14:00:00.000Z' }),
    );
    window.localStorage.setItem(SCANNED_KEY, 'true');

    const { result } = renderScan();

    expect(result.current.run?.sessionId).toBe('session-9');
    expect(result.current.scanDone).toBe(false);
    expect(result.current.scanInProgress).toBe(true);
    expect(pollOptions?.enabled).toBe(true);
    expect(pollOptions?.queryData.params.sessionId).toBe('session-9');
  });

  it('ignores a stored run that does not parse', () => {
    window.sessionStorage.setItem(RUN_KEY, '{"sessionId":1}');
    window.localStorage.setItem(SCANNED_KEY, 'true');

    const { result } = renderScan();

    expect(result.current.run).toBeNull();
    expect(result.current.scanDone).toBe(true);
    expect(pollOptions?.enabled).toBe(false);
  });
});
