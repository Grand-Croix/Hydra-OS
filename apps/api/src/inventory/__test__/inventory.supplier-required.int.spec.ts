import { ActiveRecordRegistry, type ActiveRecordContext } from '@repo/active-record';
import { createPrismaClient, DeviceRole, DeviceStatus, ServerLifecycleStatus, type PrismaClient } from '@repo/database';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InventoryRecord } from '../inventory.record';

const connectionString = process.env.DATABASE_URL;

let ctx: ActiveRecordContext | undefined;
let prisma: PrismaClient;

const seedListedServer = async (
  prisma: PrismaClient,
  name: string,
  zoneId: string,
  supplierId: string | null,
  hourlyPrice: number,
  gpuModel: string,
): Promise<string> => {
  const device = await prisma.device.create({
    data: {
      name,
      role: DeviceRole.Server,
      status: DeviceStatus.ACTIVE,
      zoneId,
      supplierId,
      server: { create: { lifecycleStatus: ServerLifecycleStatus.INVENTORY, isListed: true, hourlyPrice } },
      gpus: { create: [{ index: 0, model: gpuModel }] },
    },
  });
  return device.id;
};

describe.skipIf(!connectionString)(
  'InventoryRecord keeps supplier-less servers out of the marketplace (integration)',
  () => {
    let orgId: string;
    let zoneId: string;
    let suppliedId: string;
    let supplierlessId: string;
    const run = randomUUID().slice(0, 8);
    const gpuModel = `supplier-req-int-${run}`;

    beforeAll(async () => {
      prisma = createPrismaClient({ connectionString: connectionString! });
      ctx = { organizationId: randomUUID(), permissions: new Set(['inventory:read']) };
      ActiveRecordRegistry.configureForTest(prisma, () => ctx);

      const org = await prisma.organization.create({
        data: { name: `supplier-req-int-${run}`, tenantType: 'SupplyCustomer' },
      });
      orgId = org.id;
      const zone = await prisma.zone.create({ data: { name: `supplier-req-int-${run}`, organizationId: org.id } });
      zoneId = zone.id;

      suppliedId = await seedListedServer(prisma, `supplier-req-int-${run}-supplied`, zoneId, org.id, 200, gpuModel);
      // Cheaper, so a leak would also show up as the category start price.
      supplierlessId = await seedListedServer(
        prisma,
        `supplier-req-int-${run}-nosupplier`,
        zoneId,
        null,
        100,
        gpuModel,
      );
    }, 60_000);

    afterAll(async () => {
      await prisma?.device.deleteMany({ where: { zoneId } });
      await prisma?.zone.deleteMany({ where: { id: zoneId } });
      await prisma?.organization.deleteMany({ where: { id: orgId } });
      ActiveRecordRegistry.configureForTest(prisma, null);
      await prisma?.$disconnect();
    }, 60_000);

    it('findListableById answers null for a supplier-less server, so detail and provision 404', async () => {
      expect(await InventoryRecord.findListableById(supplierlessId)).toBeNull();
      expect((await InventoryRecord.findListableById(suppliedId))?.id).toBe(suppliedId);
    });

    it('findListings leaves the supplier-less server out of the catalog', async () => {
      const ids = (await InventoryRecord.findListings()).map((device) => device.id);

      expect(ids).toContain(suppliedId);
      expect(ids).not.toContain(supplierlessId);
    });

    it('category availability counts only the supplied server', async () => {
      const availability = await InventoryRecord.getCategoryAvailability();

      expect(availability.find((row) => row.category === gpuModel)?.onDemandCount).toBe(1);
    });

    it('category start price ignores the cheaper supplier-less server', async () => {
      const prices = await InventoryRecord.getAllCategoryPrices();

      expect(prices.find((row) => row.category === gpuModel)?.startPrice).toBe(2);
    });
  },
);
