import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TELEGRAF_CONFIG_PUBLISH_QUEUE } from '@repo/monitoring-common';
import { RedisModule } from 'src/common/redis';
import { PrismaModule } from 'src/prisma';
import { MonitoringEventsService } from './monitoring-events.service';
import { TelegrafConfigPublishConsumer } from './telegraf-config-publish.consumer';
import { TelegrafConfigPublisherService } from './telegraf-config-publisher.service';
import { TelegrafConfigReconcilerService } from './telegraf-config-reconciler.service';

@Module({
  imports: [RedisModule, PrismaModule, BullModule.registerQueue({ name: TELEGRAF_CONFIG_PUBLISH_QUEUE })],
  providers: [
    MonitoringEventsService,
    TelegrafConfigPublisherService,
    TelegrafConfigReconcilerService,
    TelegrafConfigPublishConsumer,
  ],
  exports: [TelegrafConfigPublisherService, MonitoringEventsService],
})
export class TelegrafConfigModule {}
