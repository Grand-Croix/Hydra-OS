// Decodes the bridge's golden presence hashes (bridge-presence-v1) with the hub's readers; the bridge-side writer is
// pinned in apps/bridge/src/leader-election/__test__/bridge-presence-golden.spec.ts.
import { parseStandbyHealth } from '@repo/device-domain';
import { BridgePresenceHashSchema } from '@repo/hub-bridge-protocol';
import { loadBridgeWireVectors } from 'src/common/redis/__test__/bridge-wire-vectors';
import { REDIS_KEYS } from 'src/common/redis/redis-keys';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { toPresence } from '../bridge-presence.overlay';
import { BridgePresenceInterfaceSchema } from '../bridge-presence.schema';

const DecodedSchema = z.object({
  online: z.boolean(),
  isLeader: z.boolean(),
  interfaces: z.array(z.object({ name: z.string(), macAddress: z.string(), address: z.string() })),
  activePlugins: z.array(z.object({ id: z.string(), version: z.string() })),
  dhcp: z
    .object({ isLeader: z.boolean(), hydrated: z.boolean(), answering: z.boolean(), pxePortBound: z.boolean() })
    .nullable(),
});

const corpus = loadBridgeWireVectors(
  'bridge-presence-v1',
  '569b90cb53fccd741f6e15ab442549d4b6f11a7e63bd6305d5ef11aadbd88a85',
  z.object({
    zone_id: z.string(),
    vectors: z.array(
      z.object({
        name: z.string(),
        inputs: z.object({ instance_id: z.string() }),
        wire: z.string(),
        mapping: z.record(z.string()),
        hub_now_ms: z.number().int(),
        hub_decoded: DecodedSchema,
      }),
    ),
  }),
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('bridge-presence-v1 golden corpus (hub readers)', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s decodes to the golden presence', (_l, v) => {
    vi.spyOn(Date, 'now').mockReturnValue(v.hub_now_ms);
    const { dhcp, ...presence } = v.hub_decoded;

    expect(REDIS_KEYS.bridgeInstance(corpus.zone_id, v.inputs.instance_id)).toBe(v.wire);
    expect(BridgePresenceHashSchema.parse(v.mapping)).toEqual(v.mapping);
    expect(toPresence(v.mapping)).toEqual(presence);
    expect(parseStandbyHealth(v.mapping.dhcp_standby_health)).toEqual(dhcp);
  });

  it.each(corpus.vectors.map((v) => [v.name, v] as const))(
    '%s interfaces_json parses for the presence reconciler without losing a field',
    (_l, v) => {
      const raw: unknown = JSON.parse(v.mapping.interfaces_json ?? '');
      expect(z.array(BridgePresenceInterfaceSchema).parse(raw)).toEqual(raw);
    },
  );
});
