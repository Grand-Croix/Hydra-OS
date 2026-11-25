// proves an admin-enqueued publish reaches the hub publisher, and bad jobs are dropped rather than retried.
import { describe, expect, it, vi } from 'vitest';
import { TelegrafConfigPublishConsumer } from '../telegraf-config-publish.consumer';

function makeConsumer() {
  const publisher = { publishZone: vi.fn().mockResolvedValue(undefined) };
  const events = { devicesChanged: vi.fn().mockResolvedValue(undefined) };
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return {
    consumer: new TelegrafConfigPublishConsumer(publisher as never, events as never, logger as never),
    publisher,
    events,
  };
}

describe('TelegrafConfigPublishConsumer', () => {
  it('publishes the zone an admin save names, so zone controllers see it without waiting for the daily scan', async () => {
    const { consumer, publisher } = makeConsumer();
    await consumer.process({ name: 'publish-zone', data: { zoneId: 'zone-1' } } as never);
    expect(publisher.publishZone).toHaveBeenCalledWith('zone-1');
  });

  it('lets a failed publish throw so bullmq records the job as failed instead of acking it', async () => {
    const { consumer, publisher } = makeConsumer();
    publisher.publishZone.mockRejectedValue(new Error('redis down'));
    await expect(consumer.process({ name: 'publish-zone', data: { zoneId: 'zone-1' } } as never)).rejects.toThrow(
      'redis down',
    );
  });

  it('announces the devices whose telemetry atom an admin write changed, since admin-api has no event producer', async () => {
    const { consumer, events, publisher } = makeConsumer();
    await consumer.process({ name: 'announce-devices', data: { zoneId: 'zone-1', deviceIds: ['d1', 'd2'] } } as never);
    expect(events.devicesChanged).toHaveBeenCalledWith('zone-1', ['d1', 'd2']);
    expect(publisher.publishZone).not.toHaveBeenCalled();
  });

  it('drops a device announcement with no devices', async () => {
    const { consumer, events } = makeConsumer();
    await consumer.process({ name: 'announce-devices', data: { zoneId: 'zone-1', deviceIds: [] } } as never);
    expect(events.devicesChanged).not.toHaveBeenCalled();
  });

  it('drops a malformed or unknown job instead of throwing it back into a retry loop', async () => {
    const { consumer, publisher } = makeConsumer();
    await expect(consumer.process({ name: 'publish-zone', data: {} } as never)).resolves.toBeUndefined();
    await expect(consumer.process({ name: 'other', data: { zoneId: 'zone-1' } } as never)).resolves.toBeUndefined();
    expect(publisher.publishZone).not.toHaveBeenCalled();
  });
});
