import { Global, Module } from '@nestjs/common';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from 'src/common/redis';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { MonitoringEventsService } from 'src/zctrl/telegraf/monitoring-events.service';
import { TelegrafConfigModule } from 'src/zctrl/telegraf/telegraf-config.module';
import { DeviceCoreUpdateEffects } from './device-core-update-effects.service';

@Global()
@Module({
  imports: [TelegrafConfigModule],
  providers: [
    DeviceCoreUpdateEffects,
    {
      provide: DeviceTelemetrySync,
      useFactory: (
        prisma: PrismaClient,
        redis: Redis,
        logger: LoggerService,
        events: MonitoringEventsService,
      ): DeviceTelemetrySync =>
        new DeviceTelemetrySync(prisma, redis, logger.setContext(DeviceTelemetrySync.name), (zoneId, deviceIds) =>
          events.devicesChanged(zoneId, deviceIds),
        ),
      inject: [PrismaClient, REDIS_CLIENT, LoggerService, MonitoringEventsService],
    },
  ],
  exports: [DeviceTelemetrySync, DeviceCoreUpdateEffects],
})
export class DeviceTelemetryModule {}
