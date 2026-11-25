import {
  ZoneCryptoCacheBlobSchema,
  zoneCryptoBootstrapLockRedisKey,
  zoneCryptoCacheRedisKey,
} from '@repo/hub-zctrl-protocol';
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { FakeCasRedis } from '../../common/redis/redis-client/__test__/fake-cas-redis';
import { RedisClient } from '../../common/redis/redis-client/redis.client';
import type { RedisConfig } from '../../common/redis/redis-client/redis.config';
import {
  BOOTSTRAP_LOCK_KEY,
  BOOTSTRAP_LOCK_TTL_SECONDS,
  type FetchLike,
  ZoneCryptoBootstrapService,
} from '../../startup/zone-crypto-bootstrap';
import { KEY_SIZE } from '../auth-dh.types';
import { buildZoneCryptoConfig } from '../zone-crypto.config';
import { zoneCryptoFromCacheBlob, zoneCryptoToCacheBlob } from '../zone-crypto.service';

const ZONE = '0f3c2a71-5d1e-4b8a-9c6f-2e7d8a9b1c04';
const TOKEN = 'zone-registration-token';
const EnrollRequestSchema = z.object({ zone_pub: z.string() });

function zonedClient(backend = new FakeCasRedis()): { client: RedisClient; backend: FakeCasRedis } {
  const config: RedisConfig = {
    url: 'redis://localhost:6379/0',
    host: 'localhost',
    port: 6379,
    username: '',
    password: '',
    db: 0,
    tls: false,
    tlsCaCert: '',
    prefix: ZONE,
    socketTimeout: 5,
    socketConnectTimeout: 5,
    retryOnError: true,
    maxConnections: 50,
    scanCount: 100,
    encryptionKey: 'wmjZhYLXlEQTYtwCVFNg1Q4k+5yQEQHLa87eDmf0Tmo=',
    ttls: {
      deviceNetplan: 120,
      bmcCipher: 2_592_000,
      deviceSshIp: 300,
      resolvedIp: 3600,
      deviceInitrd: 600,
      zctrlInterfaces: 300,
      syncVersion: 2_592_000,
    },
  };
  return { client: new RedisClient(config, async () => backend), backend };
}

const SNAPSHOT = {
  zonePriv: Buffer.alloc(KEY_SIZE, 1),
  zctrlLocalRoot: Buffer.alloc(KEY_SIZE, 2),
  zonePub: Buffer.alloc(KEY_SIZE, 3),
  hubPub: Buffer.alloc(KEY_SIZE, 4),
  enrolledAt: 1_730_000_000_000,
};

describe('zone_crypto wire contract with the hub backup', () => {
  it('writes the cache under the key the hub backs up, as a value the hub accepts', async () => {
    const { client, backend } = zonedClient();
    const { cacheKey } = buildZoneCryptoConfig({});

    await client.secretSet(cacheKey, zoneCryptoToCacheBlob(SNAPSHOT).toString('utf8'));

    const wire = await backend.get(zoneCryptoCacheRedisKey(ZONE));
    expect(wire).not.toBeNull();
    expect(ZoneCryptoCacheBlobSchema.safeParse(wire).success).toBe(true);
  });

  it('opens a value the hub restored byte for byte after Redis lost it', async () => {
    const { client, backend } = zonedClient();
    const { cacheKey } = buildZoneCryptoConfig({});
    await client.secretSet(cacheKey, zoneCryptoToCacheBlob(SNAPSHOT).toString('utf8'));
    const backup = await backend.get(zoneCryptoCacheRedisKey(ZONE));
    if (backup === null) throw new Error('expected the cache on the wire');

    const restored = new FakeCasRedis();
    await restored.set(zoneCryptoCacheRedisKey(ZONE), backup);
    const { client: rebooted } = zonedClient(restored);

    const blob = await rebooted.secretGet(cacheKey);
    expect(blob).not.toBeNull();
    expect(zoneCryptoFromCacheBlob(Buffer.from(blob ?? '', 'utf8'))).toEqual(SNAPSHOT);
  });

  it('holds the bootstrap lock under the key the hub checks before it restores', async () => {
    const { client, backend } = zonedClient();

    const token = await client.acquireLock(BOOTSTRAP_LOCK_KEY, BOOTSTRAP_LOCK_TTL_SECONDS);

    expect(token).not.toBeNull();
    expect(await backend.get(zoneCryptoBootstrapLockRedisKey(ZONE))).toBe(token);
  });

  it('keeps the lock the hub checks after a failed cache write until its TTL runs out', async () => {
    const { client, backend } = zonedClient();
    const fetchImpl: FetchLike = async (_input, init) => {
      const { zone_pub: zonePubHex } = EnrollRequestSchema.parse(JSON.parse(String(init?.body)));
      backend.failNextCommand = new Error('redis lost the write');
      const mac = createHmac('sha256', TOKEN)
        .update(ZONE)
        .update(Buffer.from(zonePubHex, 'hex'))
        .update(SNAPSHOT.hubPub)
        .digest('hex');
      return new Response(JSON.stringify({ hub_pub: SNAPSHOT.hubPub.toString('hex'), mac }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const service = new ZoneCryptoBootstrapService('', {
      cache: client,
      config: buildZoneCryptoConfig({ BROKKR_HUB_URL: 'https://hub.test', BROKKR_REGISTRATION_TOKEN: TOKEN }),
      zoneId: ZONE,
      codec: { fromCacheBlob: zoneCryptoFromCacheBlob, toCacheBlob: zoneCryptoToCacheBlob, setActive: () => {} },
      fetchImpl,
      markerWriter: async () => {},
      markerExists: () => false,
      sleep: async () => {},
    });

    expect(await service.run()).toBe(false);

    expect(await backend.get(zoneCryptoCacheRedisKey(ZONE))).toBeNull();
    expect(await backend.exists(zoneCryptoBootstrapLockRedisKey(ZONE))).toBe(1);
    backend.advance(BOOTSTRAP_LOCK_TTL_SECONDS - 1);
    expect(await backend.exists(zoneCryptoBootstrapLockRedisKey(ZONE))).toBe(1);
    backend.advance(1);
    expect(await backend.exists(zoneCryptoBootstrapLockRedisKey(ZONE))).toBe(0);
  });
});
