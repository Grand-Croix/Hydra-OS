import { readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';

import { getErrorMessage } from '../common/error-utils.js';
import { RedisService } from '../common/redis/redis.service.js';
import { NIL_JOB_ID } from '../constants.js';
import { logInfo, logWarning } from '../logger/logger.service.js';

import { getInitrdConfig } from './initrd.config.js';

export type InitrdCachePurgeRedis = Pick<RedisService, 'scan' | 'delete'>;

export interface InitrdCachePurgeResult {
  cacheKeys: number;
  files: number;
}

const CACHE_KEY_PATTERNS = ['device:*:initrd:*', 'discovery:*:initrd:*'];
const BUILD_LOCK_SUFFIX = ':build';
const DEVICE_LAYER_FILE = /^brokkr-discovery-.+\.img$/;
const PURGE_TIMEOUT_MS = 15_000;

// A per-device layer embeds the zone controller SSH public key at build time, so a layer cached before a key rotation keeps the old key.
@Injectable()
export class InitrdCachePurgeService implements OnApplicationBootstrap {
  constructor(@Inject(RedisService) private readonly redis: InitrdCachePurgeRedis) {}

  async onApplicationBootstrap(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), PURGE_TIMEOUT_MS);
      timer.unref();
    });
    try {
      const result = await Promise.race([this.purge(getInitrdConfig().initrdBuildsDir), timeout]);
      if (result === null) {
        void logWarning(`Initrd cache purge did not finish within ${PURGE_TIMEOUT_MS / 1000}s; continuing startup`, {
          jobId: NIL_JOB_ID,
        });
      }
    } catch (error) {
      void logWarning(`Initrd cache purge failed: ${getErrorMessage(error)}`, { jobId: NIL_JOB_ID });
    } finally {
      clearTimeout(timer);
    }
  }

  async purge(buildsDir: string): Promise<InitrdCachePurgeResult> {
    const cacheKeys = await this.purgeCacheKeys();
    const files = await this.purgeDeviceLayerFiles(buildsDir);
    void logInfo(`Purged ${cacheKeys} cached initrd layer(s) and ${files} on-disk device layer(s) at startup`, {
      jobId: NIL_JOB_ID,
    });
    return { cacheKeys, files };
  }

  private async purgeCacheKeys(): Promise<number> {
    let removed = 0;
    for (const pattern of CACHE_KEY_PATTERNS) {
      try {
        for (const key of await this.redis.scan(pattern, NIL_JOB_ID)) {
          if (key.endsWith(BUILD_LOCK_SUFFIX)) continue;
          removed += await this.redis.delete(key, NIL_JOB_ID);
        }
      } catch (error) {
        void logWarning(`Initrd cache purge failed for ${pattern}: ${getErrorMessage(error)}`, { jobId: NIL_JOB_ID });
      }
    }
    return removed;
  }

  private async purgeDeviceLayerFiles(buildsDir: string): Promise<number> {
    let entries: string[];
    try {
      entries = await readdir(buildsDir);
    } catch {
      return 0;
    }
    let removed = 0;
    for (const name of entries) {
      if (!DEVICE_LAYER_FILE.test(name)) continue;
      try {
        await unlink(join(buildsDir, name));
        removed += 1;
      } catch (error) {
        void logWarning(`Could not remove stale device layer ${name}: ${getErrorMessage(error)}`, {
          jobId: NIL_JOB_ID,
        });
      }
    }
    return removed;
  }
}
