import { createPrismaClient, DeviceRole, DeviceStatus, type PrismaClient } from '@repo/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../__test__/fresh-database';
import { isDuplicateCommissionError } from '../commissioning.service';

// Pins the real Prisma + adapter-pg unique-violation shape the commissioning classifier reads, against migrated Postgres.
describe('isDuplicateCommissionError (real migrated Postgres)', () => {
  let database: FreshDatabase | undefined;
  let prisma: PrismaClient;
  let supplierId: string;
  let zoneId: string;

  const createDevice = (name: string, internalName?: string) =>
    prisma.$transaction(async (tx) =>
      tx.device.create({
        data: { name, internalName, supplierId, zoneId, role: DeviceRole.Server, status: DeviceStatus.ACTIVE },
      }),
    );

  const caught = async (create: () => Promise<unknown>): Promise<unknown> => {
    try {
      await create();
    } catch (error) {
      return error;
    }
    throw new Error('expected the insert to violate a unique index');
  };

  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_duplicate_commission');
    prisma = createPrismaClient({ connectionString: database.url });

    const org = await prisma.organization.create({ data: { name: 'dup-org', tenantType: 'SupplyCustomer' } });
    supplierId = org.id;
    const zone = await prisma.zone.create({ data: { name: 'dup-zone', organizationId: org.id } });
    zoneId = zone.id;
  }, 180_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.drop();
  }, 60_000);

  it('recognizes a second live device with the same name in the zone as a duplicate commission', async () => {
    await createDevice('aabbccddee01');

    const error = await caught(() => createDevice('aabbccddee01'));

    expect(isDuplicateCommissionError(error)).toBe(true);
  });

  it('does not treat an internalName collision as a duplicate commission', async () => {
    await createDevice('aabbccddee02', 'rack-a-u01');

    const error = await caught(() => createDevice('aabbccddee03', 'RACK-A-U01'));

    expect(isDuplicateCommissionError(error)).toBe(false);
  });
});
