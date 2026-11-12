// Proves CONSUME_REVEAL_STASH_LUA against a live Redis (REDIS_URL, default 127.0.0.1:6379): one-time take, the
// constant consumed marker, deadline expiry and concurrent polls. Cases skip when Redis is unreachable.
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.unmock('ioredis');

import Redis from 'ioredis';

import {
  CONSUME_REVEAL_STASH_LUA,
  REVEAL_CONSUMED_TTL_SECONDS,
  REVEAL_DEADLINE_SECONDS,
  consumeRevealStash,
  revealConsumedKey,
  revealStashKey,
  writeRevealStash,
} from '../reveal-stash.crypto';

const HUB_PRIV = Buffer.from('0123456789abcdef0123456789abcdef', 'utf8');
const SECRET = { user: 'admin', pass: 'dummy-pass' };

function redisUrl(): string {
  return process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
}

async function probeRedis(): Promise<boolean> {
  const probe = new Redis(redisUrl(), {
    connectTimeout: 1_000,
    retryStrategy: () => null,
    maxRetriesPerRequest: 0,
    lazyConnect: true,
  });
  probe.on('error', () => {});
  try {
    await probe.connect();
    return (await probe.ping()) === 'PONG';
  } catch {
    return false;
  } finally {
    probe.disconnect();
  }
}

describe('consumeRevealStash input validation', () => {
  it('rejects an invalid request time before touching Redis', async () => {
    const redis = { eval: vi.fn() };

    await expect(consumeRevealStash(redis, HUB_PRIV, 'dev-1', 'req-1', new Date('x'))).rejects.toThrow(
      'Invalid reveal request time',
    );
    expect(redis.eval).not.toHaveBeenCalled();
  });
});

describe('CONSUME_REVEAL_STASH_LUA on a live Redis', () => {
  const keys: string[] = [];
  let redis: Redis | undefined;

  beforeAll(async () => {
    if (!(await probeRedis())) return;
    redis = new Redis(redisUrl(), { maxRetriesPerRequest: 0 });
    redis.on('error', () => {});
  });

  function requireRedis(skip: (reason?: string) => void): Redis {
    if (!redis) {
      skip('Redis is not available');
      throw new Error('unreachable');
    }
    return redis;
  }

  afterEach(async () => {
    if (!redis || keys.length === 0) return;
    await redis.del(...keys);
    keys.length = 0;
  });

  afterAll(() => {
    redis?.disconnect();
  });

  function revealCase() {
    const deviceId = `reveal-lua-spec-${randomUUID()}`;
    const requestId = randomUUID();
    const stashKey = revealStashKey(deviceId, requestId);
    const markerKey = revealConsumedKey(deviceId, requestId);
    keys.push(stashKey, markerKey);
    return { deviceId, requestId, stashKey, markerKey };
  }

  const recently = () => new Date(Date.now() - 10_000);

  it('hands the stash out once and sets a constant marker with its TTL', async ({ skip }) => {
    const client = requireRedis(skip);
    const { deviceId, requestId, stashKey, markerKey } = revealCase();
    await writeRevealStash(client, HUB_PRIV, deviceId, requestId, SECRET);
    const blob = await client.get(stashKey);

    const read = await consumeRevealStash(client, HUB_PRIV, deviceId, requestId, recently());

    expect(read).toEqual({ kind: 'ready', secret: SECRET });
    expect(await client.exists(stashKey)).toBe(0);
    const marker = await client.get(markerKey);
    expect(marker).toBe('1');
    expect(marker).not.toBe(blob);
    const ttl = await client.ttl(markerKey);
    expect(ttl).toBeGreaterThan(REVEAL_CONSUMED_TTL_SECONDS - 5);
    expect(ttl).toBeLessThanOrEqual(REVEAL_CONSUMED_TTL_SECONDS);
  });

  it('answers consumed on the poll after the one that took the stash', async ({ skip }) => {
    const client = requireRedis(skip);
    const { deviceId, requestId } = revealCase();
    await writeRevealStash(client, HUB_PRIV, deviceId, requestId, SECRET);
    await consumeRevealStash(client, HUB_PRIV, deviceId, requestId, recently());

    expect(await consumeRevealStash(client, HUB_PRIV, deviceId, requestId, recently())).toEqual({ kind: 'consumed' });
  });

  it('deletes a redelivered stash unread while the marker exists', async ({ skip }) => {
    const client = requireRedis(skip);
    const { deviceId, requestId, stashKey } = revealCase();
    await writeRevealStash(client, HUB_PRIV, deviceId, requestId, SECRET);
    await consumeRevealStash(client, HUB_PRIV, deviceId, requestId, recently());
    await writeRevealStash(client, HUB_PRIV, deviceId, requestId, SECRET);

    expect(await consumeRevealStash(client, HUB_PRIV, deviceId, requestId, recently())).toEqual({ kind: 'consumed' });
    expect(await client.exists(stashKey)).toBe(0);
  });

  it('returns none and writes nothing when there is no stash, no marker and no expiry flag', async ({ skip }) => {
    const client = requireRedis(skip);
    const { stashKey, markerKey } = revealCase();

    const result = await client.eval(CONSUME_REVEAL_STASH_LUA, 2, stashKey, markerKey, REVEAL_CONSUMED_TTL_SECONDS);

    expect(result).toEqual(['none']);
    expect(await client.exists(stashKey, markerKey)).toBe(0);
  });

  it('gives the blob to exactly one of two concurrent polls', async ({ skip }) => {
    const client = requireRedis(skip);
    const { deviceId, requestId } = revealCase();
    await writeRevealStash(client, HUB_PRIV, deviceId, requestId, SECRET);
    const second = new Redis(redisUrl(), { maxRetriesPerRequest: 0 });
    second.on('error', () => {});

    try {
      const reads = await Promise.all([
        consumeRevealStash(client, HUB_PRIV, deviceId, requestId, recently()),
        consumeRevealStash(second, HUB_PRIV, deviceId, requestId, recently()),
      ]);

      expect(reads.filter((read) => read.kind === 'ready')).toHaveLength(1);
      expect(reads.filter((read) => read.kind === 'consumed')).toHaveLength(1);
    } finally {
      second.disconnect();
    }
  });

  it('deletes a stash unread, sets the marker and answers expired when the flag is set', async ({ skip }) => {
    const client = requireRedis(skip);
    const { deviceId, requestId, stashKey, markerKey } = revealCase();
    await writeRevealStash(client, HUB_PRIV, deviceId, requestId, SECRET);

    const result = await client.eval(
      CONSUME_REVEAL_STASH_LUA,
      2,
      stashKey,
      markerKey,
      REVEAL_CONSUMED_TTL_SECONDS,
      '1',
    );

    expect(result).toEqual(['expired']);
    expect(await client.exists(stashKey)).toBe(0);
    expect(await client.get(markerKey)).toBe('1');
    expect(await client.ttl(markerKey)).toBeGreaterThan(0);
  });

  it('treats a stash written after the deadline as expired', async ({ skip }) => {
    const client = requireRedis(skip);
    const { deviceId, requestId, stashKey } = revealCase();
    await writeRevealStash(client, HUB_PRIV, deviceId, requestId, SECRET);
    const pastDeadline = new Date(Date.now() - (REVEAL_DEADLINE_SECONDS + 1) * 1000);

    expect(await consumeRevealStash(client, HUB_PRIV, deviceId, requestId, pastDeadline)).toEqual({ kind: 'expired' });
    expect(await client.exists(stashKey)).toBe(0);
  });
});
