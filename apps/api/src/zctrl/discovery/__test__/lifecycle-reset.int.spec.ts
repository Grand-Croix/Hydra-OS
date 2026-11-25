// Proves against a live DB that the discovery lifecycle reset re-checks the server's status at commit.
// Needs DATABASE_URL with migrations applied; each case creates and removes its own device and server.
import { PrismaPg } from '@prisma/adapter-pg';
import { ServerLifecycleStatus } from '@repo/database';
import { randomUUID } from 'crypto';
import type { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyMutations } from '../apply-mutations';
import type { CollectorContext } from '../collectors/collector.types';
import { LifecycleComposer } from '../composers/lifecycle.composer';

const logger = {
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  verbose: vi.fn(),
} as unknown as LoggerService;

describe('discovery lifecycle reset (integration, live DB)', () => {
  let prisma: PrismaClient;
  const deviceIds: string[] = [];
  const composer = new LifecycleComposer();

  const createDevice = async (lifecycleStatus: ServerLifecycleStatus) => {
    const device = await prisma.device.create({
      data: { name: `lc-${randomUUID().slice(0, 8)}`, server: { create: { lifecycleStatus } } },
    });
    deviceIds.push(device.id);
    return device.id;
  };

  const snapshot = async (deviceId: string): Promise<CollectorContext> => ({
    runId: randomUUID(),
    deviceId,
    device: await prisma.device.findUniqueOrThrow({ where: { id: deviceId }, include: { server: true } }),
    rawBundle: {},
    logger,
    resolveInterfaceName: (name) => name,
    zoneEastWestNetworkType: null,
    zoneDefaultEgressType: null,
  });

  const statusOf = async (deviceId: string) =>
    (await prisma.server.findUniqueOrThrow({ where: { deviceId } })).lifecycleStatus;

  beforeAll(() => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is required for this integration test');
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  });

  afterEach(async () => {
    await prisma.server.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    deviceIds.length = 0;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('keeps a PROVISIONING written after the run snapshotted INVENTORY', async () => {
    const deviceId = await createDevice(ServerLifecycleStatus.INVENTORY);
    const mutation = await composer.compose(await snapshot(deviceId));

    await prisma.server.update({ where: { deviceId }, data: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
    await applyMutations(prisma, deviceId, mutation, logger);

    expect(await statusOf(deviceId)).toBe(ServerLifecycleStatus.PROVISIONING);
  });

  it('resets an OFFLINE server to INVENTORY', async () => {
    const deviceId = await createDevice(ServerLifecycleStatus.OFFLINE);
    const mutation = await composer.compose(await snapshot(deviceId));

    await applyMutations(prisma, deviceId, mutation, logger);

    expect(await statusOf(deviceId)).toBe(ServerLifecycleStatus.INVENTORY);
  });
});
