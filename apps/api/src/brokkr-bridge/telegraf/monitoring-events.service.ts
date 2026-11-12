import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { MONITORING_EVENTS_QUEUE, TELEGRAF_CONFIG_CHANGED_EVENT } from '@repo/monitoring-common';
import { QueueEventsProducer } from 'bullmq';
import { Logger } from 'src/common/decorators/logger.decorator';
import { REDIS_CONFIG, type RedisTransportConnectionConfig } from 'src/common/redis';
import { LoggerService } from 'src/logger/logger.service';

// a settings change is announced once and bridges re-read the atom, so only recent events matter
const MAX_EVENTS = 100;

@Injectable()
export class MonitoringEventsService implements OnModuleDestroy {
  private readonly producers = new Map<string, QueueEventsProducer>();

  constructor(
    @Inject(REDIS_CONFIG) private readonly redisConfig: RedisTransportConnectionConfig,
    @Logger(MonitoringEventsService.name) private readonly logger: LoggerService,
  ) {}

  async telegrafConfigChanged(zoneId: string): Promise<void> {
    await this.producerFor(zoneId).publishEvent(
      { eventName: TELEGRAF_CONFIG_CHANGED_EVENT, written_at: String(Date.now()) },
      MAX_EVENTS,
    );
  }

  async removeZone(zoneId: string): Promise<void> {
    const producer = this.producers.get(zoneId);
    if (!producer) return;
    this.producers.delete(zoneId);
    await producer.close();
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.producers.values()].map((producer) => producer.close()));
  }

  // zoneId doubles as the BullMQ prefix, matching the bridge's BROKKR_ZONE_ID
  private producerFor(zoneId: string): QueueEventsProducer {
    const existing = this.producers.get(zoneId);
    if (existing) return existing;
    const producer = new QueueEventsProducer(MONITORING_EVENTS_QUEUE, {
      prefix: zoneId,
      connection: { ...this.redisConfig },
    });
    this.producers.set(zoneId, producer);
    this.logger.log(`Created monitoring events producer for zone prefix: ${zoneId}`);
    return producer;
  }
}
