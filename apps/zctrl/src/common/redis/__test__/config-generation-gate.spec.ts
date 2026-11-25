import { describe, expect, it, vi } from 'vitest';

import {
  ConfigGenerationGate,
  GatedScan,
  loadConfigSafetyIntervalMs,
  scanWhenDue,
  type ConfigScanTicket,
} from '../config-generation-gate';

function build(initial: string | null) {
  const state = { value: initial, time: 0 };
  const get = vi.fn(async () => state.value);
  const gate = new ConfigGenerationGate({ get }, { consumer: 'test', safetyIntervalMs: 60_000, now: () => state.time });
  return { gate, get, state };
}

describe('ConfigGenerationGate', () => {
  it('reads the unprefixed counter key', async () => {
    const { gate, get } = build('5');
    await gate.check('job-1');
    expect(get).toHaveBeenCalledWith('config:gen', 'job-1');
  });

  it('scans in each tick while the counter is absent', async () => {
    const { gate } = build(null);
    const first = await gate.check();
    expect(first?.reason).toBe('no-counter');
    first?.commit();
    expect((await gate.check())?.reason).toBe('no-counter');
  });

  it('scans one time for a counter value and then skips', async () => {
    const { gate } = build('5');
    const first = await gate.check();
    expect(first?.reason).toBe('changed');
    first?.commit();
    expect(await gate.check()).toBeNull();
  });

  it('scans again when the ticket was not committed', async () => {
    const { gate } = build('5');
    await gate.check();
    expect((await gate.check())?.reason).toBe('changed');
  });

  it('scans when the counter moves', async () => {
    const { gate, state } = build('5');
    (await gate.check())?.commit();
    state.value = '6';
    expect((await gate.check())?.reason).toBe('changed');
  });

  it('scans again when a write lands between the read and the commit', async () => {
    const { gate, state } = build('5');
    const ticket = await gate.check();
    state.value = '6';
    ticket?.commit();
    expect((await gate.check())?.reason).toBe('changed');
  });

  it('runs the safety scan at the interval and not before', async () => {
    const { gate, state } = build('5');
    (await gate.check())?.commit();
    state.time = 59_999;
    expect(await gate.check()).toBeNull();
    state.time = 60_000;
    const ticket = await gate.check();
    expect(ticket?.reason).toBe('safety');
    ticket?.commit();
    state.time = 60_001;
    expect(await gate.check()).toBeNull();
  });

  it('scans when the counter read fails and stores no value from it', async () => {
    const { gate, get } = build('5');
    get.mockRejectedValueOnce(new Error('ECONNRESET'));
    const ticket = await gate.check();
    expect(ticket?.reason).toBe('error');
    ticket?.commit();
    expect((await gate.check())?.reason).toBe('changed');
  });

  it('scans again when the counter is deleted after it was seen', async () => {
    const { gate, state } = build('5');
    (await gate.check())?.commit();
    state.value = null;
    expect((await gate.check())?.reason).toBe('no-counter');
  });
});

function buildGate(...tickets: Array<'ticket' | null>) {
  const commit = vi.fn();
  const check = vi.fn(async (): Promise<ConfigScanTicket | null> => null);
  for (const ticket of tickets) check.mockResolvedValueOnce(ticket === null ? null : { reason: 'changed', commit });
  return { gate: { check }, commit };
}

const copyMap = (value: Map<string, number>) => new Map(value);

describe('GatedScan', () => {
  it('scans on each call when there is no gate', async () => {
    const scan = vi.fn(async () => new Map([['a', 1]]));
    const gated = new GatedScan(null, copyMap);
    await gated.read('job-1', scan);
    await gated.read('job-1', scan);
    expect(scan).toHaveBeenCalledTimes(2);
  });

  it('passes the job id to the gate', async () => {
    const { gate } = buildGate('ticket');
    await new GatedScan(gate, copyMap).read('job-1', async () => new Map());
    expect(gate.check).toHaveBeenCalledWith('job-1');
  });

  it('commits a successful scan and returns the last good value on a skipped call', async () => {
    const { gate, commit } = buildGate('ticket', null);
    const scan = vi.fn(async () => new Map([['a', 1]]));
    const gated = new GatedScan(gate, copyMap);
    const first = await gated.read(undefined, scan);
    const second = await gated.read(undefined, scan);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(first).toEqual(new Map([['a', 1]]));
    expect(second).toEqual(new Map([['a', 1]]));
  });

  it('scans without a ticket while there is no last good value', async () => {
    const { gate, commit } = buildGate(null, null);
    const scan = vi.fn(async () => new Map([['a', 1]]));
    const gated = new GatedScan(gate, copyMap);
    expect(await gated.read(undefined, scan)).toEqual(new Map([['a', 1]]));
    await gated.read(undefined, scan);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
  });

  it('does not commit a null result and keeps the last good value', async () => {
    const { gate, commit } = buildGate('ticket', 'ticket', null);
    const gated = new GatedScan(gate, copyMap);
    await gated.read(undefined, async () => new Map([['a', 1]]));
    expect(await gated.read(undefined, async () => null)).toBeNull();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(await gated.read(undefined, async () => new Map([['b', 2]]))).toEqual(new Map([['a', 1]]));
  });

  it('does not commit a scan that throws and keeps the last good value', async () => {
    const { gate, commit } = buildGate('ticket', 'ticket', null);
    const gated = new GatedScan(gate, copyMap);
    await gated.read(undefined, async () => new Map([['a', 1]]));
    await expect(
      gated.read(undefined, async () => {
        throw new Error('ECONNRESET');
      }),
    ).rejects.toThrow('ECONNRESET');
    expect(commit).toHaveBeenCalledTimes(1);
    expect(await gated.read(undefined, async () => new Map([['b', 2]]))).toEqual(new Map([['a', 1]]));
  });

  it('returns a copy, so a caller cannot change the last good value', async () => {
    const { gate } = buildGate('ticket', null, null);
    const scanned = new Map([['a', 1]]);
    const gated = new GatedScan(gate, copyMap);
    const first = await gated.read(undefined, async () => scanned);
    expect(first).not.toBe(scanned);
    first?.set('b', 2);
    const second = await gated.read(undefined, async () => null);
    expect(second).toEqual(new Map([['a', 1]]));
    second?.clear();
    expect(await gated.read(undefined, async () => null)).toEqual(new Map([['a', 1]]));
  });
});

describe('scanWhenDue', () => {
  it('returns the skipped value and does not scan when the gate gives no ticket', async () => {
    const { gate } = buildGate(null);
    const scan = vi.fn(async () => ['10.0.0.1']);
    expect(await scanWhenDue<string[]>(gate, undefined, () => [], scan)).toEqual([]);
    expect(scan).not.toHaveBeenCalled();
  });

  it('commits after the scan resolved a value', async () => {
    const { gate, commit } = buildGate('ticket');
    expect(await scanWhenDue<string[]>(gate, undefined, () => [], async () => ['10.0.0.1'])).toEqual(['10.0.0.1']);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('rejects and does not commit when the scan throws', async () => {
    const { gate, commit } = buildGate('ticket');
    await expect(
      scanWhenDue<string[]>(gate, undefined, () => [], async () => {
        throw new Error('ECONNRESET');
      }),
    ).rejects.toThrow('ECONNRESET');
    expect(commit).not.toHaveBeenCalled();
  });
});

describe('loadConfigSafetyIntervalMs', () => {
  it('defaults to 60 seconds', () => {
    expect(loadConfigSafetyIntervalMs({})).toBe(60_000);
  });

  it('reads CONFIG_SAFETY_SCAN_SECONDS', () => {
    expect(loadConfigSafetyIntervalMs({ CONFIG_SAFETY_SCAN_SECONDS: '30' })).toBe(30_000);
  });

  it.each(['0', '-5', 'abc'])('rejects %s', (value) => {
    expect(() => loadConfigSafetyIntervalMs({ CONFIG_SAFETY_SCAN_SECONDS: value })).toThrow();
  });
});
