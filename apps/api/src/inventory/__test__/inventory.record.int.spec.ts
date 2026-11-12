import { ActiveRecordRegistry, type ActiveRecordContext } from '@repo/active-record';
import {
  createPrismaClient,
  DeploymentType,
  DeviceRole,
  DeviceStatus,
  ServerLifecycleStatus,
  type PrismaClient,
} from '@repo/database';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InventoryRecord } from '../inventory.record';

describe('InventoryRecord listable lookups (integration, live DB)', () => {
  let prisma: PrismaClient;
  let renterOrgId: string;
  let occupantOrgId: string;
  let supplierOrgId: string;
  let deployerId: string;
  const createdDeviceIds: string[] = [];
  let ctx: ActiveRecordContext | undefined;

  async function occupiedHost(lifecycleStatus: ServerLifecycleStatus, isInterruptible: boolean): Promise<string> {
    const device = await prisma.device.create({
      data: {
        name: `inv-${randomUUID().slice(0, 8)}`,
        role: DeviceRole.Server,
        status: DeviceStatus.ACTIVE,
        supplierId: supplierOrgId,
      },
    });
    createdDeviceIds.push(device.id);
    const server = await prisma.server.create({ data: { deviceId: device.id, isListed: true, lifecycleStatus } });
    await prisma.deployment.create({
      data: {
        startDate: new Date(),
        type: DeploymentType.SELF_SERVICE,
        serverId: server.id,
        deployerId,
        customerId: occupantOrgId,
        isInterruptible,
      },
    });
    return device.id;
  }

  beforeAll(async () => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is required for the inventory record integration test');
    prisma = createPrismaClient({ connectionString });
    ActiveRecordRegistry.configureForTest(prisma, () => ctx);

    renterOrgId = (
      await prisma.organization.create({
        data: { name: `it-inv-renter-${randomUUID()}`, tenantType: 'DemandCustomer' },
      })
    ).id;
    occupantOrgId = (
      await prisma.organization.create({
        data: { name: `it-inv-occupant-${randomUUID()}`, tenantType: 'DemandCustomer' },
      })
    ).id;
    supplierOrgId = (
      await prisma.organization.create({
        data: { name: `it-inv-supplier-${randomUUID()}`, tenantType: 'SupplyCustomer' },
      })
    ).id;
    deployerId = (await prisma.user.create({ data: { email: `it-inv-${randomUUID().slice(0, 8)}@example.com` } })).id;
    ctx = { organizationId: renterOrgId, permissions: new Set(['inventory:read']) };
  });

  afterAll(async () => {
    const servers = await prisma.server.findMany({
      where: { deviceId: { in: createdDeviceIds } },
      select: { id: true },
    });
    await prisma.deployment.deleteMany({ where: { serverId: { in: servers.map((s) => s.id) } } });
    await prisma.server.deleteMany({ where: { deviceId: { in: createdDeviceIds } } });
    await prisma.device.deleteMany({ where: { id: { in: createdDeviceIds } } });
    await prisma.user.deleteMany({ where: { id: deployerId } });
    await prisma.organization.deleteMany({ where: { id: { in: [renterOrgId, occupantOrgId, supplierOrgId] } } });
    ActiveRecordRegistry.configureForTest(prisma, null);
    await prisma.$disconnect();
  });

  it('finds an INVENTORY-stage host held by an interruptible deployment by id, as the listing does', async () => {
    const deviceId = await occupiedHost(ServerLifecycleStatus.INVENTORY, true);

    const listed = (await InventoryRecord.findListings()).map((aggregate) => aggregate.id);
    expect(listed).toContain(deviceId);

    const byId = await InventoryRecord.findListableById(deviceId);
    expect(byId?.id).toBe(deviceId);
  });

  it('does not find a host held by a non-interruptible deployment by id', async () => {
    const deviceId = await occupiedHost(ServerLifecycleStatus.INVENTORY, false);

    await expect(InventoryRecord.findListableById(deviceId)).resolves.toBeNull();
  });
});
