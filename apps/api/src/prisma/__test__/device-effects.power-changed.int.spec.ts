// Proves the device-effects extension emits device.power_changed once per real powerStatus change, with the scoped
// source and the device as written, and never for a no-op write. Needs DATABASE_URL.
import { createPrismaClientOptions, PrismaClient, ServerLifecycleStatus, ServerPowerStatus } from '@repo/database';
import { randomUUID } from 'crypto';
import { withPowerChangeSource } from 'src/devices/device-status-effects/power-change-source';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeviceEffectsExtension } from '../device-effects.extension';

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)('device effects extension device.power_changed (integration, live DB)', () => {
  const emit = vi.fn();
  const deviceIds: string[] = [];
  let base: PrismaClient;

  function extend(baseClient: PrismaClient) {
    return baseClient.$extends(
      createDeviceEffectsExtension({
        redisPubSub: { publish: vi.fn().mockResolvedValue(undefined) },
        statusEffectsQueue: { add: vi.fn().mockResolvedValue(undefined) },
        eventBus: { emit },
        baseClient,
        logger: { warn: vi.fn(), error: vi.fn() },
      }),
    );
  }
  let client: ReturnType<typeof extend>;

  async function server(powerStatus: ServerPowerStatus | null): Promise<string> {
    const device = await base.device.create({
      data: {
        name: `int-power-changed-${randomUUID()}`,
        server: { create: { lifecycleStatus: ServerLifecycleStatus.INVENTORY, powerStatus } },
      },
      select: { id: true },
    });
    deviceIds.push(device.id);
    return device.id;
  }

  const deviceAt = (powerStatus: ServerPowerStatus | null) =>
    expect.objectContaining({
      serverId: expect.any(String),
      lifecycleStatus: ServerLifecycleStatus.INVENTORY,
      powerStatus,
      cpuCount: 0,
    });

  function powerEvents(deviceId: string) {
    return emit.mock.calls.filter(([event, payload]) => event === 'device.power_changed' && payload.deviceId === deviceId);
  }

  beforeAll(() => {
    base = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString ?? '' }));
    client = extend(base);
  });

  beforeEach(() => emit.mockClear());

  afterAll(async () => {
    await base.server.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await base.device.deleteMany({ where: { id: { in: deviceIds } } });
    await base.$disconnect();
  });

  it('emits from, to and the scoped source when an updateMany changes powerStatus', async () => {
    const deviceId = await server(ServerPowerStatus.PoweringOff);

    await withPowerChangeSource('bridge', () =>
      client.server.updateMany({ where: { deviceId }, data: { powerStatus: ServerPowerStatus.Off } }),
    );

    expect(powerEvents(deviceId)).toEqual([
      [
        'device.power_changed',
        {
          deviceId,
          from: ServerPowerStatus.PoweringOff,
          to: ServerPowerStatus.Off,
          source: 'bridge',
          device: deviceAt(ServerPowerStatus.Off),
        },
      ],
    ]);
  });

  it('emits nothing when the write leaves powerStatus as it was', async () => {
    const deviceId = await server(ServerPowerStatus.On);

    await withPowerChangeSource('phone_home', () =>
      client.server.updateMany({ where: { deviceId }, data: { powerStatus: ServerPowerStatus.On } }),
    );

    expect(powerEvents(deviceId)).toEqual([]);
  });

  it('emits nothing when a conditional poll write matches no row', async () => {
    const deviceId = await server(ServerPowerStatus.On);

    await client.server.updateMany({
      where: { deviceId, OR: [{ powerStatus: { not: ServerPowerStatus.On } }, { powerStatus: null }] },
      data: { powerStatus: ServerPowerStatus.On },
    });

    expect(powerEvents(deviceId)).toEqual([]);
  });

  it('emits for a nested server upsert through device.update', async () => {
    const deviceId = await server(ServerPowerStatus.On);

    await withPowerChangeSource('power_command', () =>
      client.device.update({
        where: { id: deviceId },
        data: {
          server: {
            upsert: {
              create: { powerStatus: ServerPowerStatus.Rebooting },
              update: { powerStatus: ServerPowerStatus.Rebooting },
            },
          },
        },
      }),
    );

    expect(powerEvents(deviceId)).toEqual([
      [
        'device.power_changed',
        {
          deviceId,
          from: ServerPowerStatus.On,
          to: ServerPowerStatus.Rebooting,
          source: 'power_command',
          device: deviceAt(ServerPowerStatus.Rebooting),
        },
      ],
    ]);
  });

  it('reports a clear to null, and other for a write outside any source scope', async () => {
    const deviceId = await server(ServerPowerStatus.PoweringOn);

    await client.server.update({ where: { deviceId }, data: { powerStatus: null } });

    expect(powerEvents(deviceId)).toEqual([
      [
        'device.power_changed',
        { deviceId, from: ServerPowerStatus.PoweringOn, to: null, source: 'other', device: deviceAt(null) },
      ],
    ]);
  });

  it('emits nothing for a lifecycleStatus-only write', async () => {
    const deviceId = await server(ServerPowerStatus.On);

    await client.server.updateMany({ where: { deviceId }, data: { lifecycleStatus: ServerLifecycleStatus.FAILED } });

    expect(powerEvents(deviceId)).toEqual([]);
  });
});
