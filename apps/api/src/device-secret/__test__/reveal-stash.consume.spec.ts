// Pins how consumeRevealStash drives CONSUME_REVEAL_STASH_LUA (keys, TTL, expiry flag) and maps its replies, so a
// wiring regression fails without a live Redis; reveal-stash.consume.lua.spec.ts proves the script itself.
import { Buffer } from 'node:buffer';
import { describe, expect, it, vi } from 'vitest';
import {
  CONSUME_REVEAL_STASH_LUA,
  REVEAL_CONSUMED_TTL_SECONDS,
  REVEAL_DEADLINE_SECONDS,
  consumeRevealStash,
  deriveStashKey,
  encryptStash,
  revealConsumedKey,
  revealStashAad,
  revealStashKey,
} from '../reveal-stash.crypto';

const HUB_PRIV = Buffer.from('0123456789abcdef0123456789abcdef', 'utf8');
const DEVICE_ID = 'dev-1';
const REQUEST_ID = 'req-1';
const SECRET = { user: 'admin', pass: 'dummy-pass' };

const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000);
const replying = (reply: unknown) => ({ eval: vi.fn().mockResolvedValue(reply) });
const consume = (redis: ReturnType<typeof replying>, requestedAt = secondsAgo(1)) =>
  consumeRevealStash(redis, HUB_PRIV, DEVICE_ID, REQUEST_ID, requestedAt);

describe('consumeRevealStash script wiring', () => {
  it.each([
    ['inside the deadline', secondsAgo(10), '0'],
    ['at or past the deadline', secondsAgo(REVEAL_DEADLINE_SECONDS), '1'],
  ])('passes the stash key, marker key, marker TTL and expiry flag %s', async (_label, requestedAt, flag) => {
    const redis = replying(['none']);

    await consume(redis, requestedAt);

    expect(redis.eval).toHaveBeenCalledExactlyOnceWith(
      CONSUME_REVEAL_STASH_LUA,
      2,
      revealStashKey(DEVICE_ID, REQUEST_ID),
      revealConsumedKey(DEVICE_ID, REQUEST_ID),
      REVEAL_CONSUMED_TTL_SECONDS,
      flag,
    );
  });

  it.each([
    [['consumed'], { kind: 'consumed' }],
    [['expired'], { kind: 'expired' }],
    [['none'], { kind: 'pending' }],
  ])('maps the %j reply to %j', async (reply, read) => {
    expect(await consume(replying(reply))).toEqual(read);
  });

  it('opens a stash reply into the secret', async () => {
    const blob = encryptStash(
      deriveStashKey(HUB_PRIV),
      Buffer.from(JSON.stringify(SECRET), 'utf8'),
      revealStashAad(DEVICE_ID, REQUEST_ID),
    );

    expect(await consume(replying(['stash', blob]))).toEqual({ kind: 'ready', secret: SECRET });
  });

  it('rejects a reply outside the script contract', async () => {
    await expect(consume(replying(['ready']))).rejects.toThrow();
    await expect(consume(replying(['stash']))).rejects.toThrow('returned no blob');
  });
});
