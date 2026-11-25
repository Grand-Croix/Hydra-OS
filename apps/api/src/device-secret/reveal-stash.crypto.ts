import { deriveKekWrappingKey, unwrapWithKek, wrapWithKek } from '@repo/crypto';
import type { Redis } from 'ioredis';
import { Buffer } from 'node:buffer';
import { z } from 'zod';

// Reveal-stash wrapping delegates to the shared @repo/crypto kek-wrap helpers,
// domain-separated by this HKDF info label and AAD-bound to the reveal request id.

const HKDF_INFO_LABEL = 'brokkr-device-secret-reveal-stash-v1';

export function deriveStashKey(hubPriv: Buffer): Buffer {
  return deriveKekWrappingKey(hubPriv, HKDF_INFO_LABEL);
}

export function encryptStash(key: Buffer, plaintext: Buffer, requestId: string): string {
  return wrapWithKek(key, plaintext, requestId);
}

export function decryptStash(key: Buffer, blob: string, requestId: string): Buffer {
  return unwrapWithKek(key, blob, requestId);
}

// Reveal stash protocol shared by device and zone reveals: the zone controller's reply is re-encrypted with a hub-only key,
// AAD-bound to the request, and read back exactly once.
export function revealStashKey(aadDeviceId: string, requestId: string): string {
  return `device-secret:reveal:${aadDeviceId}:${requestId}`;
}
export function revealStashAad(aadDeviceId: string, requestId: string): string {
  return `${aadDeviceId}:${requestId}`;
}
export function revealConsumedKey(aadDeviceId: string, requestId: string): string {
  return `${revealStashKey(aadDeviceId, requestId)}:consumed`;
}
export const REVEAL_STASH_TTL_SECONDS = 30;
// Past this many seconds after REVEAL_REQUESTED a poll is terminal; it exceeds the stash TTL and every client deadline.
export const REVEAL_DEADLINE_SECONDS = 45;
// At least the deadline; termination after it lapses rests on the deadline check, not on this marker.
export const REVEAL_CONSUMED_TTL_SECONDS = 300;

const revealStashSchema = z.record(z.string());

export async function writeRevealStash(
  redis: Pick<Redis, 'set'>,
  hubPriv: Buffer,
  aadDeviceId: string,
  requestId: string,
  secret: Record<string, string>,
): Promise<void> {
  const blob = encryptStash(
    deriveStashKey(hubPriv),
    Buffer.from(JSON.stringify(secret), 'utf8'),
    revealStashAad(aadDeviceId, requestId),
  );
  await redis.set(revealStashKey(aadDeviceId, requestId), blob, 'EX', REVEAL_STASH_TTL_SECONDS);
}

export type RevealStashRead =
  | { kind: 'pending' }
  | { kind: 'ready'; secret: Record<string, string> }
  | { kind: 'unreadable'; error: unknown }
  | { kind: 'consumed' }
  | { kind: 'expired' };

// The marker holds a constant, never secret material; its key shares the stash's (aadDeviceId, requestId) pair.
// Taking the stash and setting the marker in one script keeps `ready` one-time across concurrent polls.
export const CONSUME_REVEAL_STASH_LUA = `
-- KEYS[1]=stash KEYS[2]=marker ARGV[1]=marker TTL s ARGV[2]='1' when expired, else '0'
local blob = redis.call('GETDEL', KEYS[1])
if redis.call('EXISTS', KEYS[2]) == 1 then return {'consumed'} end
if ARGV[2] == '1' then
  redis.call('SET', KEYS[2], '1', 'EX', ARGV[1])
  return {'expired'}
end
if blob then
  redis.call('SET', KEYS[2], '1', 'EX', ARGV[1])
  return {'stash', blob}
end
return {'none'}
`;

const consumeScriptResultSchema = z.tuple([z.enum(['consumed', 'expired', 'none', 'stash'])]).rest(z.string());

type RevealScriptClient = {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
};

/** A ready, unreadable or post-deadline stash is consumed by this call, and later calls answer `consumed`. */
export async function consumeRevealStash(
  redis: RevealScriptClient,
  hubPriv: Buffer,
  aadDeviceId: string,
  requestId: string,
  requestedAt: Date,
): Promise<RevealStashRead> {
  if (Number.isNaN(requestedAt.getTime())) {
    throw new Error(`Invalid reveal request time for ${requestId}`);
  }
  const expired = Date.now() >= requestedAt.getTime() + REVEAL_DEADLINE_SECONDS * 1000;
  const result = consumeScriptResultSchema.parse(
    await redis.eval(
      CONSUME_REVEAL_STASH_LUA,
      2,
      revealStashKey(aadDeviceId, requestId),
      revealConsumedKey(aadDeviceId, requestId),
      REVEAL_CONSUMED_TTL_SECONDS,
      expired ? '1' : '0',
    ),
  );
  const [outcome, blob] = result;
  if (outcome === 'consumed') return { kind: 'consumed' };
  if (outcome === 'expired') return { kind: 'expired' };
  if (outcome === 'none') return { kind: 'pending' };
  if (blob === undefined) throw new Error(`Reveal stash script returned no blob for ${requestId}`);
  try {
    const plaintext = decryptStash(deriveStashKey(hubPriv), blob, revealStashAad(aadDeviceId, requestId));
    return { kind: 'ready', secret: revealStashSchema.parse(JSON.parse(plaintext.toString('utf8'))) };
  } catch (error) {
    return { kind: 'unreadable', error };
  }
}
