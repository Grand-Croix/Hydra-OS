import { getErrorMessage } from '../common/error-utils';
import { getLeaderConfig } from '../leader-election/leader-election.config';
import { getLogger } from '../logger/logger.service';

export const REGISTRY_HASHES_TTL_MS = 10_000;

export interface RegistryHashesRedis {
  scan(pattern: string, jobId?: string): Promise<string[]>;
  hgetall(key: string, jobId?: string): Promise<Record<string, string>>;
}

export type RegistryHashesRead = { ok: true; hashes: Record<string, string>[] } | { ok: false };

export class RegistryUnavailableError extends Error {}

// process-wide on purpose: every registry reader shares one SCAN, whichever Redis client it holds
let lastGood: { hashes: Record<string, string>[]; at: number } | null = null;
let inFlight: Promise<RegistryHashesRead> | null = null;

export function readRegistryHashes(
  redis: RegistryHashesRedis,
  jobId = '',
  now: () => number = Date.now,
): Promise<RegistryHashesRead> {
  if (lastGood !== null && now() - lastGood.at < REGISTRY_HASHES_TTL_MS) {
    return Promise.resolve({ ok: true, hashes: lastGood.hashes });
  }
  if (inFlight !== null) return inFlight;
  const read = refresh(redis, jobId, now).finally(() => {
    if (inFlight === read) inFlight = null;
  });
  inFlight = read;
  return read;
}

async function refresh(redis: RegistryHashesRedis, jobId: string, now: () => number): Promise<RegistryHashesRead> {
  const config = getLeaderConfig();
  let keys: string[];
  try {
    keys = await redis.scan(`${config.registryKeyPrefix}*`, jobId);
  } catch (error) {
    void getLogger().warning(`zone controller registry read failed: ${getErrorMessage(error)} job=${jobId}`);
    if (lastGood !== null && now() - lastGood.at < config.registryTtlSeconds * 1000) {
      return { ok: true, hashes: lastGood.hashes };
    }
    return { ok: false };
  }

  const hashes: Record<string, string>[] = [];
  let skipped = false;
  for (const key of [...keys].sort()) {
    try {
      const data = await redis.hgetall(key, jobId);
      if (data && Object.keys(data).length > 0) hashes.push(data);
    } catch (error) {
      skipped = true;
      void getLogger().warning(`zone controller registry read skipped ${key}: ${getErrorMessage(error)} job=${jobId}`);
    }
  }
  // a partial registry is never cached, so the next call reads again
  if (!skipped) lastGood = { hashes, at: now() };
  return { ok: true, hashes };
}

export async function requireRegistryHashes(redis: RegistryHashesRedis, jobId = ''): Promise<Record<string, string>[]> {
  const read = await readRegistryHashes(redis, jobId);
  if (!read.ok) throw new RegistryUnavailableError('zone controller registry is not readable');
  return read.hashes;
}

export function resetRegistryHashesForTests(): void {
  lastGood = null;
  inFlight = null;
}
