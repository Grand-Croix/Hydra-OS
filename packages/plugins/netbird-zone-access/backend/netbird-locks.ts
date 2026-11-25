import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { PLUGIN_REDIS_CLIENT, type PluginRedisClient } from '@hydrahost/plugin-sdk';
import { ConflictException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { getErrorMessage } from '@repo/utils';

export interface NetbirdLockTiming {
  ttlSeconds: number;
  waitMs: number;
  pollMs: number;
}

export const NETBIRD_LOCK_TIMING = Symbol('NETBIRD_LOCK_TIMING');

// A converge's many sequential NetBird calls can each stall ~4 min under 429 backoff; 1 hour
// matches ReconcileAllRunner's run-lock, which covers a strict superset of this work.
export const DEFAULT_NETBIRD_LOCK_TIMING: NetbirdLockTiming = { ttlSeconds: 60 * 60, waitMs: 60_000, pollMs: 250 };

export function zoneLockKey(zoneId: string): string {
  return `run-lock:netbird-zone:${zoneId}`;
}

export function groupLockKey(groupId: string): string {
  return `run-lock:netbird-group:${groupId}`;
}

@Injectable()
export class NetbirdLocks {
  private readonly logger = new Logger(NetbirdLocks.name);

  constructor(
    @Inject(PLUGIN_REDIS_CLIENT) private readonly redis: PluginRedisClient,
    @Optional() @Inject(NETBIRD_LOCK_TIMING) private readonly timing: NetbirdLockTiming = DEFAULT_NETBIRD_LOCK_TIMING,
  ) {}

  withZone<T>(zoneId: string, run: () => Promise<T>): Promise<T> {
    return this.hold(zoneLockKey(zoneId), `zone ${zoneId}`, run);
  }

  withGroup<T>(groupId: string, run: () => Promise<T>): Promise<T> {
    return this.hold(groupLockKey(groupId), `group ${groupId}`, run);
  }

  private async hold<T>(key: string, subject: string, run: () => Promise<T>): Promise<T> {
    const token = randomUUID();
    await this.acquire(key, token, subject);
    try {
      return await run();
    } finally {
      await this.release(key, token, subject);
    }
  }

  private async acquire(key: string, token: string, subject: string): Promise<void> {
    const deadline = Date.now() + this.timing.waitMs;
    while (!(await this.redis.setIfAbsent(key, token, this.timing.ttlSeconds))) {
      if (Date.now() >= deadline) {
        throw new ConflictException(`Another NetBird reconcile of ${subject} is still running`);
      }
      await sleep(this.timing.pollMs);
    }
  }

  private async release(key: string, token: string, subject: string): Promise<void> {
    try {
      if ((await this.redis.get(key)) === token) await this.redis.del(key);
    } catch (error) {
      this.logger.warn(`Failed to release the NetBird lock of ${subject}: ${getErrorMessage(error)}`);
    }
  }
}
