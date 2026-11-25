import { z } from 'zod';

export const ZONE_CRYPTO_CACHE_KEY = 'zone_crypto';

export const ZONE_CRYPTO_BOOTSTRAP_LOCK_KEY = 'zone_crypto:bootstrap_lock';

export const zoneCryptoCacheRedisKey = (zoneId: string): string => `${zoneId}:${ZONE_CRYPTO_CACHE_KEY}`;

export const zoneCryptoBootstrapLockRedisKey = (zoneId: string): string =>
  `${zoneId}:lock:${ZONE_CRYPTO_BOOTSTRAP_LOCK_KEY}`;

const AT_REST_NONCE_BYTES = 12;
const AT_REST_TAG_BYTES = 16;
export const ZONE_CRYPTO_CACHE_BLOB_MAX_LENGTH = 4096;
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const decodedBase64Length = (value: string): number => (value.length / 4) * 3 - (value.match(/=+$/)?.[0].length ?? 0);

export const ZoneCryptoCacheBlobSchema = z
  .string()
  .min(1)
  .max(ZONE_CRYPTO_CACHE_BLOB_MAX_LENGTH)
  .regex(BASE64_RE, 'not canonical base64')
  .refine((value) => decodedBase64Length(value) > AT_REST_NONCE_BYTES + AT_REST_TAG_BYTES, {
    message: 'shorter than an at-rest envelope',
  });

export type ZoneCryptoCacheBlob = z.infer<typeof ZoneCryptoCacheBlobSchema>;
