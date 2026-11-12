import { Test } from '@nestjs/testing';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { createDeviceTelemetrySyncMock } from '@repo/lifecycle/testing';
import type { Job } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeviceNotificationsService } from '../../device-notifications/device-notifications.service';
import { DeviceStatusEffectsConsumer } from '../device-status-effects.consumer';
import { STATUS_TRANSITION_JOB } from '../device-status-effects.types';
import { StatusTransitionType } from '../transitions';

const DEVICE_ID = '550e8400-e29b-41d4-a716-446655440042';

describe('DeviceStatusEffectsConsumer cause pass-through', () => {
  const notifications = { handleStatusTransitionNotification: vi.fn().mockResolvedValue(undefined) };
  const deviceTelemetrySync = createDeviceTelemetrySyncMock();
  let consumer: DeviceStatusEffectsConsumer;

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DeviceStatusEffectsConsumer,
        { provide: DeviceNotificationsService, useValue: notifications },
        { provide: DeviceTelemetrySync, useValue: deviceTelemetrySync },
        {
          provide: 'LoggerServiceDeviceStatusEffectsConsumer',
          useValue: { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
        },
      ],
    }).compile();
    consumer = moduleRef.get(DeviceStatusEffectsConsumer);
  });

  const bullJob = (cause: unknown) =>
    ({
      name: STATUS_TRANSITION_JOB,
      data: {
        deviceId: DEVICE_ID,
        transition: StatusTransitionType.InventorySuccess,
        fromStatus: 'PROVISIONING',
        toStatus: 'INVENTORY',
        ...(cause === undefined ? {} : { cause }),
      },
    }) as Job<unknown, unknown, string>;

  it.each([
    ['a revert-marked cause', { jobId: 'j', revert: true }, { jobId: 'j', revert: true }],
    ['an unmarked cause', { jobId: 'j' }, { jobId: 'j' }],
    ['no cause (a job queued before causes existed)', undefined, null],
  ])('passes %s to the notification handler', async (_label, cause, expected) => {
    await consumer.process(bullJob(cause));

    expect(notifications.handleStatusTransitionNotification).toHaveBeenCalledOnce();
    const [transition, deviceId, context] = notifications.handleStatusTransitionNotification.mock.calls[0];
    expect(transition).toBe(StatusTransitionType.InventorySuccess);
    expect(deviceId).toBe(DEVICE_ID);
    expect(context.cause).toStrictEqual(expected);
  });

  it('rebuilds the device telemetry atom, whose vpc public address depends on the lifecycle status', async () => {
    await consumer.process(bullJob(undefined));

    expect(deviceTelemetrySync.markDirty).toHaveBeenCalledWith([DEVICE_ID]);
  });
});
