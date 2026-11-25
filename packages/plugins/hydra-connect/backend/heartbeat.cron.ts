import { PLUGIN_REDIS_CLIENT, type PluginRedisClient } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { getErrorMessage } from '@repo/utils';

import type { HydraConnectConfig } from '../schemas';
import { HYDRA_CONNECT_CONFIG } from './config.token';
import { HEARTBEAT_LOCK_KEY, HEARTBEAT_LOCK_TTL_SECONDS } from './connector.constants';
import { ConnectorService } from './connector.service';

interface Heartbeater {
  heartbeat(): Promise<void>;
}

@Injectable()
export class HeartbeatCron {
  private readonly logger = new Logger(HeartbeatCron.name);

  constructor(
    @Inject(HYDRA_CONNECT_CONFIG) private readonly config: HydraConnectConfig,
    @Inject(ConnectorService) private readonly connector: Heartbeater,
    @Inject(PLUGIN_REDIS_CLIENT) private readonly redis: PluginRedisClient,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'hydra-connect-heartbeat' })
  async tick(): Promise<void> {
    if (!this.config.enabled) return;
    try {
      if (!(await this.redis.setIfAbsent(HEARTBEAT_LOCK_KEY, '1', HEARTBEAT_LOCK_TTL_SECONDS))) return;
      await this.connector.heartbeat();
    } catch (error) {
      this.logger.error(`Hydra Connect heartbeat failed: ${getErrorMessage(error)}`);
    }
  }
}
