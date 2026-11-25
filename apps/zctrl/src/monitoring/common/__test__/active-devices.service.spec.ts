import { describe, expect, it, vi } from 'vitest';

import {
  extractAddress,
  extractBmcIp,
  getCachedDeviceTelemetry,
  iterActiveDeviceIds,
  type ActiveDevicesCache,
} from '../active-devices.service';

function makeCache(overrides: Partial<ActiveDevicesCache> = {}): ActiveDevicesCache {
  return {
    scan: vi.fn(async () => []),
    get: vi.fn(async () => null),
    ...overrides,
  };
}

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const v of gen) out.push(v);
  return out;
}

describe('iterActiveDeviceIds', () => {
  it('extracts device ids from device-metadata atom keys', async () => {
    const cache = makeCache({
      scan: vi.fn(async () => ['device:42:telemetry', 'device:1234:telemetry', 'device:abc-uuid-99:telemetry']),
    });
    const ids = await collect(iterActiveDeviceIds(cache));
    expect(ids.sort()).toEqual(['1234', '42', 'abc-uuid-99']);
  });

  it('ignores unrelated keys defensively', async () => {
    const cache = makeCache({
      scan: vi.fn(async () => [
        'device:42:telemetry',
        'totally:unrelated:key',
        'device:telemetry',
        'device:7:telemetry',
        'device:9:device_record',
      ]),
    });
    const ids = await collect(iterActiveDeviceIds(cache));
    expect(ids.sort()).toEqual(['42', '7']);
  });

  it('rejects when cache.scan throws, so a redis error is never read as an empty zone', async () => {
    const cache = makeCache({
      scan: vi.fn(async () => {
        throw new Error('redis down');
      }),
    });
    await expect(collect(iterActiveDeviceIds(cache))).rejects.toThrow('redis down');
  });

  it('supports composite device ids with embedded colons after segment slicing', async () => {
    const cache = makeCache({
      scan: vi.fn(async () => ['device:a:b:telemetry']),
    });
    const ids = await collect(iterActiveDeviceIds(cache));
    expect(ids).toEqual(['a:b']);
  });
});

describe('getCachedDeviceTelemetry', () => {
  it('returns parsed json on hit', async () => {
    const cache = makeCache({
      get: vi.fn(async () => JSON.stringify({ id: 42, interfaces: [] })),
    });
    const data = await getCachedDeviceTelemetry(cache, '42');
    expect(data).toEqual({ id: 42, interfaces: [] });
  });

  it('returns null on miss', async () => {
    const cache = makeCache({ get: vi.fn(async () => null) });
    expect(await getCachedDeviceTelemetry(cache, '42')).toBeNull();
  });

  it('returns null on malformed json', async () => {
    const cache = makeCache({ get: vi.fn(async () => 'not-json') });
    expect(await getCachedDeviceTelemetry(cache, '42')).toBeNull();
  });

  it('returns null when cache.get throws', async () => {
    const cache = makeCache({
      get: vi.fn(async () => {
        throw new Error('redis down');
      }),
    });
    expect(await getCachedDeviceTelemetry(cache, '42')).toBeNull();
  });
});

describe('extractBmcIp', () => {
  it('reads the bmc address the hub picked', () => {
    expect(extractBmcIp({ bmc_ip: '10.4.0.31' })).toBe('10.4.0.31');
  });

  it('returns null when the hub found no bmc address', () => {
    expect(extractBmcIp({ bmc_ip: null })).toBeNull();
    expect(extractBmcIp({})).toBeNull();
  });
});

describe('extractAddress', () => {
  const blob = { bmc_ip: '10.4.0.31', private_ip: '10.9.0.5', public_ip: '203.0.113.5' };

  it('reads each family from its own hub-picked key', () => {
    expect(extractAddress(blob, 'ipmi')).toBe('10.4.0.31');
    expect(extractAddress(blob, 'private')).toBe('10.9.0.5');
    expect(extractAddress(blob, 'public')).toBe('203.0.113.5');
  });

  it('treats an absent or empty public address as no public ping target', () => {
    expect(extractAddress({ ...blob, public_ip: null }, 'public')).toBeNull();
    expect(extractAddress({ ...blob, public_ip: '' }, 'public')).toBeNull();
  });

  it('returns null for an unknown family or absent blob', () => {
    expect(extractAddress(blob, 'bogus')).toBeNull();
    expect(extractAddress(null, 'private')).toBeNull();
  });
});
