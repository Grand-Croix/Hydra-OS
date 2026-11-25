import { createPrismaClientOptions, PrismaClient, ServerLifecycleStatus } from '@repo/database';
import { randomUUID } from 'crypto';
import { withTransitionCause } from 'src/devices/device-status-effects/transition-cause';
import { StatusTransitionType } from 'src/devices/device-status-effects/transitions';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeviceEffectsExtension } from '../device-effects.extension';

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)('device effects extension transition cause (integration, live DB)', () => {
  const add = vi.fn().mockResolvedValue(undefined);
  const publish = vi.fn().mockResolvedValue(undefined);
  const deviceIds: string[] = [];
  let base: PrismaClient;

  function extend(baseClient: PrismaClient) {
    return baseClient.$extends(
      createDeviceEffectsExtension({
        redisPubSub: { publish },
        statusEffectsQueue: { add },
        eventBus: { emit: vi.fn() },
        baseClient,
        logger: { warn: vi.fn(), error: vi.fn() },
      }),
    );
  }
  let client: ReturnType<typeof extend>;

  async function inventoryServer(): Promise<string> {
    const device = await base.device.create({
      data: {
        name: `int-transition-cause-${randomUUID()}`,
        server: { create: { lifecycleStatus: ServerLifecycleStatus.INVENTORY } },
      },
      select: { id: true },
    });
    deviceIds.push(device.id);
    return device.id;
  }

  function failWrite(deviceId: string) {
    return client.server.updateMany({ where: { deviceId }, data: { lifecycleStatus: ServerLifecycleStatus.FAILED } });
  }

  function queuedFailure(deviceId: string) {
    return add.mock.calls
      .map((call) => call[1])
      .find((payload) => payload.deviceId === deviceId && payload.toStatus === ServerLifecycleStatus.FAILED);
  }

  function queuedInventory(deviceId: string) {
    return add.mock.calls
      .map((call) => call[1])
      .find((payload) => payload.deviceId === deviceId && payload.toStatus === ServerLifecycleStatus.INVENTORY);
  }

  beforeAll(() => {
    base = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString ?? '' }));
    client = extend(base);
  });

  beforeEach(() => {
    add.mockClear();
    publish.mockClear();
  });

  afterAll(async () => {
    await base.server.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await base.device.deleteMany({ where: { id: { in: deviceIds } } });
    await base.$disconnect();
  });

  it('stamps the cause onto the queued transition for a FAILED write made inside withTransitionCause', async () => {
    const deviceId = await inventoryServer();

    await withTransitionCause({ jobId: 'job-a' }, () => failWrite(deviceId));

    expect(queuedFailure(deviceId)).toMatchObject({
      fromStatus: ServerLifecycleStatus.INVENTORY,
      cause: { jobId: 'job-a' },
      occurredAt: expect.any(String),
    });
  });

  it('stamps no cause for a FAILED write made outside any cause scope', async () => {
    const deviceId = await inventoryServer();

    await failWrite(deviceId);

    expect(queuedFailure(deviceId)).toMatchObject({ cause: null });
  });

  it('stamps no cause for a write run with a null cause inside an outer scope', async () => {
    const deviceId = await inventoryServer();

    await withTransitionCause({ jobId: 'outer' }, () => withTransitionCause(null, () => failWrite(deviceId)));

    expect(queuedFailure(deviceId)).toMatchObject({ cause: null });
  });

  it('keeps concurrent FAILED writes attributed to their own jobs', async () => {
    const [first, second] = await Promise.all([inventoryServer(), inventoryServer()]);

    await Promise.all([
      withTransitionCause({ jobId: 'job-first' }, () => failWrite(first)),
      withTransitionCause({ jobId: 'job-second' }, () => failWrite(second)),
    ]);

    expect(queuedFailure(first)?.cause).toEqual({ jobId: 'job-first' });
    expect(queuedFailure(second)?.cause).toEqual({ jobId: 'job-second' });
  });

  it('carries the revert marker onto the queued transition and still publishes the SSE update', async () => {
    const deviceId = await inventoryServer();
    await client.server.updateMany({
      where: { deviceId },
      data: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING },
    });
    publish.mockClear();

    await withTransitionCause({ jobId: 'job-revert', revert: true }, () =>
      client.server.updateMany({ where: { deviceId }, data: { lifecycleStatus: ServerLifecycleStatus.INVENTORY } }),
    );

    expect(queuedInventory(deviceId)).toMatchObject({
      transition: StatusTransitionType.InventorySuccess,
      cause: { jobId: 'job-revert', revert: true },
    });
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ deviceId, status: 'inventory' }));
  });
});
