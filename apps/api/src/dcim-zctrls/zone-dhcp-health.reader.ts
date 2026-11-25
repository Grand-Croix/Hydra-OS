import type { ZoneControllerDhcpHealth } from '@repo/api-client';
import { parseStandbyHealth } from '@repo/device-domain';
import { ZoneControllerPresenceHashSchema } from '@repo/hub-zctrl-protocol';
import type Redis from 'ioredis';
import { scanKeys } from 'src/common/redis';
import { REDIS_KEYS } from 'src/common/redis/redis-keys';
import { toPresence } from './zctrl-presence.overlay';

/** The DHCP standby health of every zone controller instance the zone presence lists; throws when Redis cannot be read. */
export async function readZoneDhcpHealth(redis: Redis, zoneId: string): Promise<ZoneControllerDhcpHealth[]> {
  const keys = await scanKeys(redis, REDIS_KEYS.zctrlInstance(zoneId));
  const zctrls: ZoneControllerDhcpHealth[] = [];
  for (const key of keys.sort()) {
    const hash = await redis.hgetall(key);
    const parsed = ZoneControllerPresenceHashSchema.safeParse(hash);
    if (!parsed.success) continue;
    const presence = toPresence(hash);
    zctrls.push({
      instanceId: parsed.data.instance_id,
      online: presence.online,
      isLeader: presence.isLeader,
      dhcp: parseStandbyHealth(parsed.data.dhcp_standby_health),
    });
  }
  return zctrls;
}
