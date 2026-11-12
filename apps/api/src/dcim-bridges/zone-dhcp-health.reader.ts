import type { ZoneBridgeDhcpHealth } from '@repo/api-client';
import { parseStandbyHealth } from '@repo/device-domain';
import { BridgePresenceHashSchema } from '@repo/hub-bridge-protocol';
import type Redis from 'ioredis';
import { scanKeys } from 'src/common/redis';
import { REDIS_KEYS } from 'src/common/redis/redis-keys';
import { toPresence } from './bridge-presence.overlay';

/** The DHCP standby health of every bridge instance the zone presence lists; throws when Redis cannot be read. */
export async function readZoneDhcpHealth(redis: Redis, zoneId: string): Promise<ZoneBridgeDhcpHealth[]> {
  const keys = await scanKeys(redis, REDIS_KEYS.bridgeInstance(zoneId));
  const bridges: ZoneBridgeDhcpHealth[] = [];
  for (const key of keys.sort()) {
    const hash = await redis.hgetall(key);
    const parsed = BridgePresenceHashSchema.safeParse(hash);
    if (!parsed.success) continue;
    const presence = toPresence(hash);
    bridges.push({
      instanceId: parsed.data.instance_id,
      online: presence.online,
      isLeader: presence.isLeader,
      dhcp: parseStandbyHealth(parsed.data.dhcp_standby_health),
    });
  }
  return bridges;
}
