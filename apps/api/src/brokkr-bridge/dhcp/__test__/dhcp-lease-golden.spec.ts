// Decodes the bridge's golden lease records (dhcp-lease-record-v1) with the hub's DhcpLeaseReader; the bridge-side
// writer is pinned in apps/bridge/src/dhcp/lease-store/__test__/dhcp-lease-record-golden.spec.ts.
import { DhcpLeaseReader, deviceRedisKeys } from '@repo/device-domain';
import { loadBridgeWireVectors } from 'src/common/redis/__test__/bridge-wire-vectors';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const corpus = loadBridgeWireVectors(
  'dhcp-lease-record-v1',
  'a7fa8fa490774a5ce8f058d6bb4b96540855b6399aa8afc0fdea233095320b3e',
  z.object({
    zone_id: z.string(),
    vectors: z.array(
      z.object({
        name: z.string(),
        now_seconds: z.number(),
        input: z.object({ ip: z.string() }),
        wire: z.string(),
        bytes: z.string(),
        hub_decoded: z.object({
          ip: z.string(),
          mac: z.string(),
          hostname: z.string().nullable(),
          expiresAt: z.number().int(),
        }),
      }),
    ),
  }),
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('dhcp-lease-record-v1 golden corpus (hub reader)', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s decodes to the golden lease', (_l, v) => {
    const warn = vi.fn();
    const reader = new DhcpLeaseReader({ scan: vi.fn(), mget: vi.fn(), get: vi.fn(), set: vi.fn(), del: vi.fn() }, warn);

    expect(deviceRedisKeys.dhcpLease(corpus.zone_id, v.input.ip)).toBe(v.wire);
    expect(reader.parse(v.wire, v.bytes)).toEqual(v.hub_decoded);
    expect(warn).not.toHaveBeenCalled();
  });

  it('lists every golden lease for the zone while it is live, sorted by address', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Math.min(...corpus.vectors.map((v) => v.now_seconds)) * 1000);
    const byKey = new Map(corpus.vectors.map((v) => [v.wire, v.bytes]));
    const scanned: [string, string[]] = ['0', [...byKey.keys()].reverse()];
    const reader = new DhcpLeaseReader(
      {
        scan: vi.fn(async () => scanned),
        mget: vi.fn(async (...keys: string[]) => keys.map((key) => byKey.get(key) ?? null)),
        get: vi.fn(),
        set: vi.fn(),
        del: vi.fn(),
      },
      vi.fn(),
    );

    expect(await reader.listForZone(corpus.zone_id)).toEqual(corpus.vectors.map((v) => v.hub_decoded));
  });
});
