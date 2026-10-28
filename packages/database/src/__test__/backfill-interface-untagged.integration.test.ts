import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261005120000_interface_untagged/migration.sql', import.meta.url),
  'utf8',
);

class Rollback extends Error {}

describe.skipIf(!connectionString)('interface untagged migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('flags exactly the interfaces that had an untagged vlan before dropping the column', async () => {
    let untaggedByName: Record<string, boolean> = {};

    await prisma
      .$transaction(async (tx) => {
        const org = await tx.organization.create({
          data: { name: `backfill-untagged-${Date.now()}`, tenantType: 'DemandCustomer' },
        });
        const zone = await tx.zone.create({ data: { name: 'zone', organizationId: org.id } });
        const vlan = await tx.vlan.create({
          data: { name: 'vlan104', vid: 104, organizationId: org.id, zoneId: zone.id },
        });
        const device = await tx.device.create({ data: { name: `backfill-untagged-${Date.now()}` } });
        await tx.$executeRawUnsafe(
          `ALTER TABLE "Interface" DROP COLUMN "untagged", ADD COLUMN "untaggedVlanId" TEXT,
           ADD CONSTRAINT "Interface_untaggedVlanId_fkey" FOREIGN KEY ("untaggedVlanId") REFERENCES "Vlan"("id")`,
        );
        await tx.$executeRawUnsafe(
          `INSERT INTO "Interface" (id, "deviceId", name, "untaggedVlanId", "updatedAt")
           VALUES (gen_random_uuid(), $1, 'access', $2, now()), (gen_random_uuid(), $1, 'trunk', NULL, now())`,
          device.id,
          vlan.id,
        );

        await tx.$executeRawUnsafe(MIGRATION_SQL);

        const rows = await tx.interface.findMany({
          where: { deviceId: device.id },
          select: { name: true, untagged: true },
        });
        untaggedByName = Object.fromEntries(rows.map((row) => [row.name, row.untagged]));
        throw new Rollback();
      })
      .catch((error: unknown) => {
        if (!(error instanceof Rollback)) throw error;
      });

    expect(untaggedByName).toEqual({ access: true, trunk: false });
  });
});
