import { WebhookEventType } from '@repo/database';
import { LayerRecord } from '@repo/layers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryRecord } from '../inventory.record';
import { InventoryService } from '../inventory.service';

describe('InventoryService.triggerListingEvent – decommission paths', () => {
  const scheduleDelivery = vi.fn().mockResolvedValue(undefined);
  const webhookDeliveryService = { scheduleDelivery };
  const webhookRepo = { findMany: vi.fn().mockResolvedValue([{ id: 'wh-1' }]) };
  const logger = { warn: vi.fn(), error: vi.fn(), log: vi.fn(), debug: vi.fn() };

  const tombstonedAggregate = {
    id: 'device-1',
    name: 'host-1',
    role: 'Server',
    deletedAt: new Date('2026-11-05T00:00:00Z'),
    server: {
      lifecycleStatus: 'INVENTORY',
      isListed: true,
      deployments: [],
      serversInReservationInvite: [],
    },
  };

  const liveAggregate = {
    id: 'device-1',
    name: 'host-1',
    role: 'Server',
    deletedAt: null,
    server: {
      lifecycleStatus: 'INVENTORY',
      isListed: true,
      deployments: [],
      serversInReservationInvite: [],
    },
  };

  let service: InventoryService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new InventoryService(
      webhookDeliveryService as never,
      webhookRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      logger as never,
    );
    vi.spyOn(LayerRecord, 'findLayerSummaries').mockResolvedValue([]);
  });

  afterEach(() => vi.restoreAllMocks());

  it('schedules one DECOMMISSIONED delivery for a tombstoned device', async () => {
    vi.spyOn(InventoryRecord, 'findById').mockResolvedValue(tombstonedAggregate as never);

    await service.triggerListingEvent(WebhookEventType.DEVICE_LISTING_DECOMMISSIONED, 'device-1');

    expect(scheduleDelivery).toHaveBeenCalledTimes(1);
    const [, eventDto] = scheduleDelivery.mock.calls[0];
    expect(eventDto.eventType).toBe(WebhookEventType.DEVICE_LISTING_DECOMMISSIONED);
    expect(eventDto.data.id).toBe('device-1');
  });

  it('skips non-decommission events for a tombstoned device', async () => {
    vi.spyOn(InventoryRecord, 'findById').mockResolvedValue(tombstonedAggregate as never);

    await service.triggerListingEvent(WebhookEventType.DEVICE_LISTING_UPDATED, 'device-1');

    expect(scheduleDelivery).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledWith('Skipping DEVICE_LISTING_UPDATED for decommissioned device device-1');
  });

  it('schedules a delivery for a live device as before', async () => {
    vi.spyOn(InventoryRecord, 'findById').mockResolvedValue(liveAggregate as never);

    await service.triggerListingEvent(WebhookEventType.DEVICE_LISTING_UPDATED, 'device-1');

    expect(scheduleDelivery).toHaveBeenCalledTimes(1);
    expect(logger.debug).not.toHaveBeenCalled();
  });
});
