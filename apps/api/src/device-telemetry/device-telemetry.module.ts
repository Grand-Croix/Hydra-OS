import { Global, Module } from '@nestjs/common';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from 'src/common/redis';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';

@Global()
@Module({
  providers: [
    {
      provide: DeviceTelemetrySync,
      useFactory: (prisma: PrismaClient, redis: Redis, logger: LoggerService): DeviceTelemetrySync =>
        new DeviceTelemetrySync(prisma, redis, logger.setContext(DeviceTelemetrySync.name)),
      inject: [PrismaClient, REDIS_CLIENT, LoggerService],
    },
  ],
  exports: [DeviceTelemetrySync],
})
export class DeviceTelemetryModule {}
