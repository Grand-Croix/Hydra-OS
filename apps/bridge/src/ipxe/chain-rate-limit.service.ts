import { Injectable, Optional } from '@nestjs/common';

import { getErrorMessage } from '../common/error-utils';
import { RedisService } from '../common/redis/redis.service';
import { logWarning } from '../logger/logger.service';

const KEY_PREFIX = 'rl:chain';
const DEFAULT_RATE_LIMIT = 60;
const DEFAULT_RATE_WINDOW_S = 60;

export interface ChainRateLimitConfig {
  limit: number;
  windowS: number;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function buildChainRateLimitConfig(env: NodeJS.ProcessEnv = process.env): ChainRateLimitConfig {
  return {
    limit: parsePositiveInt(env.IPXE_CHAIN_RATE_LIMIT, DEFAULT_RATE_LIMIT),
    windowS: parsePositiveInt(env.IPXE_CHAIN_RATE_WINDOW_S, DEFAULT_RATE_WINDOW_S),
  };
}

@Injectable()
export class ChainRateLimitService {
  private readonly limit: number;
  private readonly windowS: number;
  private outageLogged = false;

  constructor(
    private readonly redis: RedisService,
    @Optional() config: ChainRateLimitConfig = buildChainRateLimitConfig(),
  ) {
    this.limit = config.limit;
    this.windowS = config.windowS;
  }

  // Fixed-window counter keyed on client IP. Fail-open: boot PXE must survive a Redis blip.
  async check(clientIp: string, jobId?: string): Promise<boolean> {
    try {
      const count = await this.redis.incrWindow(`${KEY_PREFIX}:${clientIp}`, this.windowS, jobId);
      this.outageLogged = false;
      return count <= this.limit;
    } catch (error) {
      if (!this.outageLogged) {
        this.outageLogged = true;
        await logWarning(`chain rate limiter unavailable, failing open: ${getErrorMessage(error)}`, { jobId });
      }
      return true;
    }
  }
}
