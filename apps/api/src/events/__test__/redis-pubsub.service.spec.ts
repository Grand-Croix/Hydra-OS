import { ConfigService } from '@nestjs/config';
import { SSE_CHANNEL } from '@repo/device-domain';
import { LoggerService } from 'src/logger/logger.service';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redis = vi.hoisted(() => {
  const instances: Array<{
    subscribe: ReturnType<typeof vi.fn>;
    publish: ReturnType<typeof vi.fn>;
    handlers: Map<string, (...args: unknown[]) => void>;
  }> = [];
  class FakeRedis {
    handlers = new Map<string, (...args: unknown[]) => void>();
    subscribe = vi.fn().mockResolvedValue(2);
    unsubscribe = vi.fn().mockResolvedValue(0);
    publish = vi.fn().mockResolvedValue(1);
    disconnect = vi.fn();
    constructor() {
      instances.push(this);
    }
    on(event: string, handler: (...args: unknown[]) => void): this {
      this.handlers.set(event, handler);
      return this;
    }
  }
  return { instances, FakeRedis };
});

vi.mock('ioredis', () => ({ default: redis.FakeRedis }));

import { NOTIFICATION_SSE_CHANNEL, RedisPubSubService } from '../redis-pubsub.service';

describe('RedisPubSubService notification pings', () => {
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), verbose: vi.fn() };
  let service: RedisPubSubService;
  let deliver: (channel: string, message: string) => void;

  beforeEach(async () => {
    vi.clearAllMocks();
    redis.instances.length = 0;
    const config = {
      getOrThrow: vi.fn().mockReturnValue('redis://localhost:6379'),
      get: vi.fn().mockReturnValue(undefined),
    } as unknown as ConfigService;
    service = new RedisPubSubService(config, logger as unknown as LoggerService);
    await service.onModuleInit();
    // The constructor opens the publisher first, then the subscriber.
    const subscriber = redis.instances[1];
    const onMessage = subscriber.handlers.get('message');
    if (!onMessage) throw new Error('RedisPubSubService registered no message handler');
    deliver = (channel, message) => onMessage(channel, message);
  });

  it('subscribes to the device and notification channels', () => {
    expect(redis.instances[1].subscribe).toHaveBeenCalledWith(SSE_CHANNEL, NOTIFICATION_SSE_CHANNEL);
  });

  it('publishes a ping for the user on the notification channel', async () => {
    await service.publishNotificationPing('user-a');

    expect(redis.instances[0].publish).toHaveBeenCalledWith(
      NOTIFICATION_SSE_CHANNEL,
      JSON.stringify({ userId: 'user-a' }),
    );
  });

  it('routes a notification channel message to notificationPings$ and not deviceEvents$', () => {
    const pings: unknown[] = [];
    const devices: unknown[] = [];
    service.notificationPings$.subscribe((ping) => pings.push(ping));
    service.deviceEvents$.subscribe((event) => devices.push(event));

    deliver(NOTIFICATION_SSE_CHANNEL, JSON.stringify({ userId: 'user-a' }));

    expect(pings).toEqual([{ userId: 'user-a' }]);
    expect(devices).toEqual([]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid JSON', '{not json'],
    ['a payload without userId', JSON.stringify({ user: 'user-a' })],
  ])('drops %s with one warning', (_label, message) => {
    const pings: unknown[] = [];
    service.notificationPings$.subscribe((ping) => pings.push(ping));

    deliver(NOTIFICATION_SSE_CHANNEL, message);

    expect(pings).toEqual([]);
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('[SSE] Failed to parse notification ping');
  });

  it('ignores messages on other channels', () => {
    const pings: unknown[] = [];
    service.notificationPings$.subscribe((ping) => pings.push(ping));

    deliver('sse:something-else', JSON.stringify({ userId: 'user-a' }));

    expect(pings).toEqual([]);
  });
});
