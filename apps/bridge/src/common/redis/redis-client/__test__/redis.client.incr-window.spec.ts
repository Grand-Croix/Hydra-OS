import { describe, expect, it } from 'vitest';

import { FakeCasRedis } from './fake-cas-redis';
import { RedisClient } from '../redis.client';
import type { RedisConfig } from '../redis.config';

const CONFIG: RedisConfig = {
  url: 'redis://localhost:6379/0',
  host: 'localhost',
  port: 6379,
  username: '',
  password: '',
  db: 0,
  tls: false,
  tlsCaCert: '',
  prefix: '',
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
    bridgeInterfaces: 300,
    syncVersion: 2_592_000,
  },
};

function makeClient(prefix = ''): { client: RedisClient; fake: FakeCasRedis } {
  const fake = new FakeCasRedis();
  return { client: new RedisClient({ ...CONFIG, prefix }, async () => fake), fake };
}

describe('RedisClient.incrWindow fixed-window counter', () => {
  it('counts up 1, 2, 3 ... within one window', async () => {
    const { client } = makeClient();

    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(1);
    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(2);
    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(3);
  });

  it('derives the window TTL from the ARGV wiring', async () => {
    const { client, fake } = makeClient();

    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(1);

    // Window is still alive 59s into a 60s TTL set from the script's ARGV[1].
    fake.advance(59);
    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(2);

    // Cumulatively past the 60s expiry, the counter restarts at 1.
    fake.advance(61);
    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(1);
  });

  it('does not refresh the TTL on later increments (expire-if-first)', async () => {
    const { client, fake } = makeClient();

    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(1);

    fake.advance(50);
    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(2);
    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(3);

    // A renew-on-every-incr bug would keep the window alive here; expire-if-first expires it.
    fake.advance(11);
    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(1);
  });

  it('applies the configured Redis prefix to the counter key', async () => {
    const { client, fake } = makeClient('testpfx');

    await expect(client.incrWindow('rl:chain:1.2.3.4', 60)).resolves.toBe(1);

    await expect(fake.get('testpfx:rl:chain:1.2.3.4')).resolves.toBe('1');
  });

  it('returns a number, not a string', async () => {
    const { client } = makeClient();

    const result = await client.incrWindow('rl:chain:1.2.3.4', 60);

    expect(typeof result).toBe('number');
    expect(result).toBe(1);
  });
});
