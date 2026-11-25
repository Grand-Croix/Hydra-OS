import { PLUGIN_EVENT_BUS, type PluginEventBus } from '@hydrahost/plugin-sdk';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient as DatabaseClient } from '@repo/database';
import { bindChangelogAudit } from '@repo/database/extensions/changelog-audit';
import type { Queue } from 'bullmq';
import { ContextModule } from 'src/common/context/context.module';
import { ContextService } from 'src/common/context/context.service';
import { DEVICE_STATUS_EFFECTS_QUEUE } from 'src/devices/device-status-effects/device-status-effects.types';
import { RedisPubSubService } from 'src/events/redis-pubsub.service';
import { LoggerService } from 'src/logger/logger.service';
import { composeAuditedClient } from './audited-client';
import { changelogActorFromContext } from './changelog-actor';
import { PrismaClient } from './prisma.client';

const DEVICE_EFFECTS_LOGGER_TOKEN = 'LoggerServiceDeviceEffectsExtension';

@Global()
@Module({
  imports: [BullModule.registerQueue({ name: DEVICE_STATUS_EFFECTS_QUEUE }), ContextModule],
  providers: [
    {
      provide: DEVICE_EFFECTS_LOGGER_TOKEN,
      useFactory: (logger: LoggerService) => {
        logger.setContext('DeviceEffectsExtension');
        return logger;
      },
      inject: [LoggerService],
    },
    {
      provide: PrismaClient,
      useFactory: (
        configService: ConfigService,
        redisPubSub: RedisPubSubService,
        statusEffectsQueue: Queue,
        logger: LoggerService,
        eventBus: PluginEventBus,
        contextService: ContextService,
      ) => {
        const connectionString = configService.getOrThrow<string>('DATABASE_URL');
        const lookup = () => changelogActorFromContext(contextService);
        // The plain client, not the injectable subclass, so no Nest hook ends the pool while requests and BullMQ
        // jobs still run: enableGracefulShutdown ends it after app.close().
        const adapter = bindChangelogAudit(new PrismaPg({ connectionString }), lookup);
        const baseClient = new DatabaseClient({ adapter });
        const extendedClient = composeAuditedClient(
          baseClient,
          { redisPubSub, statusEffectsQueue, eventBus, logger },
          lookup,
        );
        return Object.assign(extendedClient, { onModuleInit: () => baseClient.$connect() });
      },
      inject: [
        ConfigService,
        RedisPubSubService,
        getQueueToken(DEVICE_STATUS_EFFECTS_QUEUE),
        DEVICE_EFFECTS_LOGGER_TOKEN,
        PLUGIN_EVENT_BUS,
        ContextService,
      ],
    },
  ],
  exports: [PrismaClient],
})
export class PrismaModule {}
