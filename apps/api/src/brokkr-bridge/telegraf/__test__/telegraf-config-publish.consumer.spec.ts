// proves an admin-enqueued publish reaches the hub publisher, and bad jobs are dropped rather than retried.
import { describe, expect, it, vi } from 'vitest';
import { TelegrafConfigPublishConsumer } from '../telegraf-config-publish.consumer';

function makeConsumer() {
  const publisher = { publishZone: vi.fn().mockResolvedValue(undefined) };
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { consumer: new TelegrafConfigPublishConsumer(publisher as never, logger as never), publisher };
}

describe('TelegrafConfigPublishConsumer', () => {
  it('publishes the zone an admin save names, so bridges see it without waiting for the daily scan', async () => {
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

  it('drops a malformed or unknown job instead of throwing it back into a retry loop', async () => {
    const { consumer, publisher } = makeConsumer();
    await expect(consumer.process({ name: 'publish-zone', data: {} } as never)).resolves.toBeUndefined();
    await expect(consumer.process({ name: 'other', data: { zoneId: 'zone-1' } } as never)).resolves.toBeUndefined();
    expect(publisher.publishZone).not.toHaveBeenCalled();
  });
});
