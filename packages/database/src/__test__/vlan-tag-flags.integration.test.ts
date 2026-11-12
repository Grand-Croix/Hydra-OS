import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261104120000_vlan_tag_flags/migration.sql', import.meta.url),
  'utf8',
);

const SERVER_ACCESS_VLAN = '22de3f84-46a6-4fab-9431-1f3ae03959c7';
const BRIDGE_ACCESS_VLAN = 'd68b3344-d03f-4a37-92a3-4642a4d86656';

class Rollback extends Error {}

describe.skipIf(!connectionString)('vlan tag flags migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('clears only the listed side on the listed vlans and leaves every other vlan tagged', async () => {
    let flagsByName: Record<string, { tagServers: boolean; tagBridges: boolean }> = {};

    await prisma
      .$transaction(async (tx) => {
        const org = await tx.organization.create({
          data: { name: `vlan-tag-flags-${Date.now()}`, tenantType: 'DemandCustomer' },
        });
        await tx.vlan.createMany({
          data: [
            { id: SERVER_ACCESS_VLAN, name: 'server-access', vid: 300, organizationId: org.id },
            { id: BRIDGE_ACCESS_VLAN, name: 'bridge-access', vid: 104, organizationId: org.id },
            { name: 'control', vid: 400, organizationId: org.id },
          ],
        });
        await tx.$executeRawUnsafe(
          `ALTER TABLE "Vlan" DROP COLUMN "tagServers", DROP COLUMN "tagBridges";
           ALTER TABLE "Interface" ADD COLUMN "untagged" BOOLEAN NOT NULL DEFAULT false`,
        );

        await tx.$executeRawUnsafe(MIGRATION_SQL);

        const rows = await tx.vlan.findMany({
          where: { organizationId: org.id },
          select: { name: true, tagServers: true, tagBridges: true },
        });
        flagsByName = Object.fromEntries(
          rows.map(({ name, tagServers, tagBridges }) => [name, { tagServers, tagBridges }]),
        );
        throw new Rollback();
      })
      .catch((error: unknown) => {
        if (!(error instanceof Rollback)) throw error;
      });

    expect(flagsByName).toEqual({
      'server-access': { tagServers: false, tagBridges: true },
      'bridge-access': { tagServers: true, tagBridges: false },
      control: { tagServers: true, tagBridges: true },
    });
  });
});
