import { ServiceUnavailableException } from '@nestjs/common';

import type { RedisCloudZoneAclConfig } from '../schemas';

export function isPlanMode(config: Pick<RedisCloudZoneAclConfig, 'mode'>): boolean {
  return config.mode === 'plan';
}

export class RedisCloudPlanModeException extends ServiceUnavailableException {
  constructor(refused: string) {
    super(`${refused} is refused: the RedisCloud plugin runs in plan mode (REDISCLOUD_MODE=plan) and writes nothing`);
  }
}
