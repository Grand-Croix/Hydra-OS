// The announcement follows an atom that is already written, so it must never turn that write into an error.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { publishEvent } = vi.hoisted(() => ({ publishEvent: vi.fn() }));

vi.mock('bullmq', () => ({
  QueueEventsProducer: class {
    publishEvent = publishEvent;
    close = vi.fn();
  },
}));

import { MonitoringEventsService } from '../monitoring-events.service';

const ZONE = '00000000-0000-0000-0000-111111111111';

describe('MonitoringEventsService.devicesChanged', () => {
  const logger = { log: vi.fn(), warn: vi.fn() };
  const service = new MonitoringEventsService({ host: 'redis', port: 6379 } as never, logger as never);

  beforeEach(() => {
    publishEvent.mockReset().mockResolvedValue(undefined);
    logger.warn.mockReset();
  });

  it('publishes the device ids comma-joined, since stream fields are strings', async () => {
    await service.devicesChanged(ZONE, ['d1', 'd2']);

    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: 'telegraf.devices.changed', device_ids: 'd1,d2' }),
      expect.any(Number),
    );
  });

  it('publishes nothing for an empty list', async () => {
    await service.devicesChanged(ZONE, []);

    expect(publishEvent).not.toHaveBeenCalled();
  });

  it('resolves and warns with the zone and device count when the publish fails', async () => {
    publishEvent.mockRejectedValue(new Error('redis down'));

    await expect(service.devicesChanged(ZONE, ['d1', 'd2'])).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`2 device\\(s\\) in zone ${ZONE}.*redis down`)),
    );
  });
});
