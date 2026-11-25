import { CIPHER_DETECTION_LIST } from '@repo/ipmi';

import { ttlOrNone as canonicalTtlOrNone, loadRedisConfig } from '../../common/redis/redis-client/redis.config';

export interface IpmiConfig {
  commandTimeout: number;
  cipherDetectionList: (string | number | null)[];
  cipherCacheDir: string;
  ttlBmcCipher: number;
  // Backoff after a total cipher-detection failure — negative-cached this long so a BMC with bad
  // creds / a dead account is not re-probed (a fresh RMCP+ handshake) on every call.
  ttlBmcCipherFailure: number;
}

const INT_RE = /^[+-]?\d(_?\d)*$/;

function envInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const v = env[name];
  if (v === undefined) return fallback;
  const trimmed = v.trim();
  if (!INT_RE.test(trimmed)) {
    throw new Error(`${name} must be an integer, got ${v}`);
  }
  const n = Number.parseInt(trimmed.replace(/_/g, ''), 10);
  if (!Number.isFinite(n)) {
    throw new Error(`${name} must be an integer, got ${v}`);
  }
  return n;
}

export function buildIpmiConfig(env: NodeJS.ProcessEnv = process.env): IpmiConfig {
  return {
    commandTimeout: envInt(env, 'IPMI_COMMAND_TIMEOUT', 30),
    cipherDetectionList: [...CIPHER_DETECTION_LIST],
    cipherCacheDir: '/ipmi_ciphers',
    ttlBmcCipher: loadRedisConfig().ttls.bmcCipher,
    ttlBmcCipherFailure: envInt(env, 'IPMI_BMC_CIPHER_FAILURE_TTL', 600),
  };
}

let _ipmiConfig: IpmiConfig | null = null;

export function getIpmiConfig(): IpmiConfig {
  if (_ipmiConfig === null) _ipmiConfig = buildIpmiConfig();
  return _ipmiConfig;
}

export const ttlOrNone = canonicalTtlOrNone;
