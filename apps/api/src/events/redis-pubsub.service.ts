import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type DeviceEvent, DeviceEventSchema, SSE_CHANNEL } from '@repo/device-domain';
import Redis from 'ioredis';
import { Subject } from 'rxjs';
import { Logger } from 'src/common/decorators/logger.decorator';
import { createRedisConnectionConfig } from 'src/common/redis/redis.config';
import { LoggerService } from 'src/logger/logger.service';
import { z } from 'zod';

export const NOTIFICATION_SSE_CHANNEL = 'sse:notifications';

const NotificationPingSchema = z.object({
  userId: z.string(),
});

export type NotificationPing = z.infer<typeof NotificationPingSchema>;

@Injectable()
export class RedisPubSubService implements OnModuleInit, OnModuleDestroy {
  private publisher: Redis;
  private subscriber: Redis;

  readonly deviceEvents$ = new Subject<DeviceEvent>();
  readonly notificationPings$ = new Subject<NotificationPing>();

  constructor(
    private readonly configService: ConfigService,
    @Logger(RedisPubSubService.name) private readonly logger: LoggerService,
  ) {
    const config = createRedisConnectionConfig({
      redisUrl: this.configService.getOrThrow('REDIS_URL'),
      redisCaCert: this.configService.get('REDIS_CA_CERT'),
      nodeTlsRejectUnauthorized: this.configService.get('NODE_TLS_REJECT_UNAUTHORIZED'),
    });

    if (!config) {
      throw new Error('REDIS_URL must be defined for RedisPubSubService');
    }

    const redisOptions = config.tls ? { tls: config.tls } : {};
    this.publisher = new Redis(config.url, redisOptions);
    this.subscriber = new Redis(config.url, redisOptions);
  }

  async onModuleInit() {
    await this.subscriber.subscribe(SSE_CHANNEL, NOTIFICATION_SSE_CHANNEL);
    this.subscriber.on('message', (channel, message) => {
      if (channel === SSE_CHANNEL) {
        try {
          const event = DeviceEventSchema.parse(JSON.parse(message));
          this.logger.log(`[SSE] Received from Redis: type=${event.type}, device=${event.deviceId}`);
          this.deviceEvents$.next(event);
        } catch {
          this.logger.warn('[SSE] Failed to parse Redis pub/sub message');
        }
        return;
      }
      if (channel !== NOTIFICATION_SSE_CHANNEL) return;
      try {
        this.notificationPings$.next(NotificationPingSchema.parse(JSON.parse(message)));
      } catch {
        this.logger.warn('[SSE] Failed to parse notification ping');
      }
    });
    this.logger.log('[SSE] Redis pub/sub subscribed to channel: ' + SSE_CHANNEL);
  }

  async onModuleDestroy() {
    await this.subscriber.unsubscribe(SSE_CHANNEL, NOTIFICATION_SSE_CHANNEL);
    this.subscriber.disconnect();
    this.publisher.disconnect();
  }

  async publish(event: DeviceEvent) {
    this.logger.log(`[SSE] Publishing to Redis: type=${event.type}, device=${event.deviceId}`);
    await this.publisher.publish(SSE_CHANNEL, JSON.stringify(event));
  }

  async publishNotificationPing(userId: string): Promise<void> {
    await this.publisher.publish(NOTIFICATION_SSE_CHANNEL, JSON.stringify({ userId }));
  }
}
