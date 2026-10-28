import { describe, expect, it, vi } from 'vitest';
import { readZoneDhcpHealth } from '../zone-dhcp-health.reader';

const ZONE = '550e8400-e29b-41d4-a716-446655440000';

function setup(hashes: Record<string, Record<string, string>> | Error) {
  const redis = {
    scan: vi.fn(async () => {
      if (hashes instanceof Error) throw hashes;
      return ['0', Object.keys(hashes)] as [string, string[]];
    }),
    hgetall: vi.fn(async (key: string) => (hashes instanceof Error ? {} : (hashes[key] ?? {}))),
  };
  return { redis };
}

const fresh = () => String(Date.now() / 1000);
const standby = JSON.stringify({
  is_leader: true,
  hydrated: true,
  answering: true,
  pxe_port_bound: true,
  claim_failure_count: 0,
  last_claim_error: null,
  hydrate_stalled_since: null,
});

describe('readZoneDhcpHealth', () => {
  it('reads every instance of the zone in key order with its standby health', async () => {
    const { redis } = setup({
      [`${ZONE}:bridge:instance:bridge-b`]: { instance_id: 'bridge-b', registered_at: fresh(), is_leader: 'False' },
      [`${ZONE}:bridge:instance:bridge-a`]: {
        instance_id: 'bridge-a',
        registered_at: fresh(),
        is_leader: 'True',
        dhcp_standby_health: standby,
      },
    });
    await expect(readZoneDhcpHealth(redis as never, ZONE)).resolves.toEqual([
      {
        instanceId: 'bridge-a',
        online: true,
        isLeader: true,
        dhcp: { isLeader: true, hydrated: true, answering: true, pxePortBound: true },
      },
      { instanceId: 'bridge-b', online: true, isLeader: false, dhcp: null },
    ]);
    expect(redis.scan).toHaveBeenCalledWith('0', 'MATCH', `${ZONE}:bridge:instance:*`, 'COUNT', expect.any(Number));
  });

  it('reports a stale presence as offline and a health field it cannot parse as no report', async () => {
    const { redis } = setup({
      [`${ZONE}:bridge:instance:bridge-a`]: {
        instance_id: 'bridge-a',
        registered_at: String(Date.now() / 1000 - 600),
        dhcp_standby_health: '{not json',
      },
      [`${ZONE}:bridge:instance:bridge-b`]: {
        instance_id: 'bridge-b',
        registered_at: fresh(),
        dhcp_standby_health: JSON.stringify({ answering: 'yes' }),
      },
    });
    const out = await readZoneDhcpHealth(redis as never, ZONE);
    expect(out.map((b) => [b.instanceId, b.online, b.dhcp])).toEqual([
      ['bridge-a', false, null],
      ['bridge-b', true, null],
    ]);
  });

  it('skips a hash with no instance id and answers an empty list for a zone with no bridge', async () => {
    const { redis } = setup({ [`${ZONE}:bridge:instance:ghost`]: { registered_at: fresh() } });
    await expect(readZoneDhcpHealth(redis as never, ZONE)).resolves.toEqual([]);
    await expect(readZoneDhcpHealth(setup({}).redis as never, ZONE)).resolves.toEqual([]);
  });

  it('throws when redis cannot be scanned', async () => {
    const { redis } = setup(new Error('ECONNREFUSED'));
    await expect(readZoneDhcpHealth(redis as never, ZONE)).rejects.toThrow('ECONNREFUSED');
  });
});
