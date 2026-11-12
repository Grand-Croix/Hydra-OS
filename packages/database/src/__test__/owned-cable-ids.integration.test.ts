import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, ownedCableIds, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

class Rollback extends Error {}

describe.skipIf(!connectionString)('ownedCableIds', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('keeps a cable whose far port was deleted with its live end, and drops foreign and endless cables', async () => {
    let owned: Record<string, boolean> = {};

    await prisma
      .$transaction(async (tx) => {
        const suffix = Date.now();
        const org = await tx.organization.create({
          data: { name: `owned-cable-${suffix}`, tenantType: 'SupplyCustomer' },
        });
        const other = await tx.organization.create({
          data: { name: `owned-cable-other-${suffix}`, tenantType: 'SupplyCustomer' },
        });
        const mine = await tx.device.create({ data: { name: `owned-cable-mine-${suffix}`, supplierId: org.id } });
        const theirs = await tx.device.create({
          data: { name: `owned-cable-theirs-${suffix}`, supplierId: other.id },
        });
        const port = (deviceId: string, name: string) => tx.interface.create({ data: { deviceId, name } });
        const cable = async (label: string, a: string, b: string) => {
          const created = await tx.cable.create({
            data: {
              label,
              terminations: {
                create: [
                  { cableSide: 'A', terminationType: 'INTERFACE', terminationId: a },
                  { cableSide: 'B', terminationType: 'INTERFACE', terminationId: b },
                ],
              },
            },
          });
          return [label, created.id] as const;
        };

        const ownA = await port(mine.id, 'own-a');
        const ownB = await port(mine.id, 'own-b');
        const near = await port(mine.id, 'near');
        const gone = await port(mine.id, 'gone');
        const goneA = await port(mine.id, 'gone-a');
        const goneB = await port(theirs.id, 'gone-b');
        const foreignA = await port(mine.id, 'foreign-a');
        const foreignB = await port(theirs.id, 'foreign-b');
        const cables = [
          await cable('both-mine', ownA.id, ownB.id),
          await cable('far-end-deleted', near.id, gone.id),
          await cable('both-ends-deleted', goneA.id, goneB.id),
          await cable('foreign-far-end', foreignA.id, foreignB.id),
        ];
        // Port deletes refuse cabled ports; a far end that predates that guard is removed under the cable here.
        await tx.interface.deleteMany({ where: { id: { in: [gone.id, goneA.id, goneB.id] } } });

        const rows = await tx.$queryRaw<Array<{ cableId: string }>>`
          SELECT "cableId" FROM (${ownedCableIds(org.id)}) owned
        `;
        const ids = new Set(rows.map((row) => row.cableId));
        owned = Object.fromEntries(cables.map(([label, id]) => [label, ids.has(id)]));
        throw new Rollback();
      })
      .catch((error: unknown) => {
        if (!(error instanceof Rollback)) throw error;
      });

    expect(owned).toEqual({
      'both-mine': true,
      'far-end-deleted': true,
      'both-ends-deleted': false,
      'foreign-far-end': false,
    });
  });
});
