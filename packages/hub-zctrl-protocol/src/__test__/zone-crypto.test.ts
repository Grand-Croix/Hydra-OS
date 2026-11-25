import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  ZONE_CRYPTO_CACHE_BLOB_MAX_LENGTH,
  ZoneCryptoCacheBlobSchema,
  zoneCryptoBootstrapLockRedisKey,
  zoneCryptoCacheRedisKey,
} from '../zone-crypto.js';

const ZONE = 'deca8b4c-2e65-4f75-96e5-67bdcdc9d79a';

describe('zone-crypto redis keys', () => {
  it('builds the zone-prefixed cache key the zone controller writes', () => {
    expect(zoneCryptoCacheRedisKey(ZONE)).toBe(`${ZONE}:zone_crypto`);
  });

  it('builds the zone-prefixed bootstrap lock key the zone controller holds while enrolling', () => {
    expect(zoneCryptoBootstrapLockRedisKey(ZONE)).toBe(`${ZONE}:lock:zone_crypto:bootstrap_lock`);
  });
});

describe('ZoneCryptoCacheBlobSchema', () => {
  it('accepts an at-rest envelope of any padding', () => {
    for (const size of [29, 30, 31, 400]) {
      const blob = randomBytes(size).toString('base64');
      expect(ZoneCryptoCacheBlobSchema.parse(blob)).toBe(blob);
    }
  });

  it('rejects canonical base64 no longer than nonce plus tag', () => {
    for (const value of [randomBytes(28).toString('base64'), 'QUJD']) {
      const result = ZoneCryptoCacheBlobSchema.safeParse(value);
      expect(result.error?.issues.map((issue) => issue.message)).toEqual(['shorter than an at-rest envelope']);
    }
  });

  it('rejects non-base64 input', () => {
    const urlSafe = Buffer.alloc(60, 0xfb).toString('base64url');
    for (const value of ['', 'not base64!', '{"zone_priv":"00"}', `${randomBytes(60).toString('base64')}\n`, urlSafe]) {
      expect(ZoneCryptoCacheBlobSchema.safeParse(value).success).toBe(false);
    }
  });

  it('rejects base64 whose padding is not canonical', () => {
    const envelope = randomBytes(60).toString('base64');
    const padded = randomBytes(61).toString('base64');
    for (const value of ['QUJD=', `${envelope}=`, `${envelope}==`, `${padded}=`, `${padded.slice(0, -2)}=`]) {
      const result = ZoneCryptoCacheBlobSchema.safeParse(value);
      expect(result.error?.issues.map((issue) => issue.message)).toContain('not canonical base64');
    }
  });

  it('rejects a value over the length cap', () => {
    const tooLong = 'A'.repeat(ZONE_CRYPTO_CACHE_BLOB_MAX_LENGTH + 4);
    expect(ZoneCryptoCacheBlobSchema.safeParse(tooLong).success).toBe(false);
  });
});
