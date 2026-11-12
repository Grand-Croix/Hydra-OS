import { ActiveRecordRegistry } from '@repo/active-record';
import { createPrismaClient, DeviceRole, ServerLifecycleStatus, type PrismaClient } from '@repo/database';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InventoryRecord, type CategoryAvailability } from '../inventory.record';

// Proves GPU-less listed servers are counted under the 'cpu' category. The category and stock-status
// expressions are raw SQL over several tables, so this runs against migrated Postgres, not a mocked client.
const RUN = randomUUID().slice(0, 8);
const GPU_MODEL = `cat-avail-int-${RUN}`;

describe('InventoryRecord.getCategoryAvailability (integration, live DB)', () => {
  let prisma: PrismaClient;
  let organizationId: string;
  const deviceIds: string[] = [];

  const seedListedServer = async (name: string, lifecycleStatus: ServerLifecycleStatus, gpuModel?: string) => {
    const device = await prisma.device.create({
      data: { name: `${name}-${RUN}`, supplierId: organizationId, role: DeviceRole.Server },
    });
    deviceIds.push(device.id);
    await prisma.server.create({ data: { deviceId: device.id, lifecycleStatus, isListed: true, hourlyPrice: 100 } });
    if (gpuModel) await prisma.gpu.create({ data: { deviceId: device.id, index: 0, model: gpuModel } });
    return device.id;
  };

  const categoryRow = async (category: string): Promise<CategoryAvailability | undefined> =>
    (await InventoryRecord.getCategoryAvailability()).find((row) => row.category === category);

  beforeAll(async () => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is required for the category-availability integration test');
    prisma = createPrismaClient({ connectionString });
    ActiveRecordRegistry.configureForTest(prisma, null);

    const organization = await prisma.organization.create({
      data: { name: `cat-avail-${RUN}`, tenantType: 'SupplyCustomer' },
    });
    organizationId = organization.id;

    await seedListedServer('cpu-on-demand', ServerLifecycleStatus.INVENTORY);
    await seedListedServer('cpu-reserve', ServerLifecycleStatus.PROVISIONED);
    await seedListedServer('gpu-on-demand', ServerLifecycleStatus.INVENTORY, GPU_MODEL);
  }, 60_000);

  afterAll(async () => {
    await prisma.gpu.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.server.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    ActiveRecordRegistry.configureForTest(prisma, null);
    await prisma.$disconnect();
  });

  it('reports a GPU-less INVENTORY server as cpu stock on demand', async () => {
    const cpu = await categoryRow('cpu');

    expect(cpu).toBeDefined();
    expect(cpu?.hasOnDemand).toBe(true);
    expect(cpu?.onDemandCount).toBeGreaterThanOrEqual(1);
  });

  it('reports a GPU-less PROVISIONED server as cpu reserve stock', async () => {
    const cpu = await categoryRow('cpu');

    expect(cpu?.hasReserve).toBe(true);
    expect(cpu?.reserveCount).toBeGreaterThanOrEqual(1);
  });

  it('still categorises a GPU server by its first GPU model', async () => {
    expect(await categoryRow(GPU_MODEL)).toMatchObject({
      onDemandCount: 1,
      reserveCount: 0,
      preorderCount: 0,
    });
  });
});
