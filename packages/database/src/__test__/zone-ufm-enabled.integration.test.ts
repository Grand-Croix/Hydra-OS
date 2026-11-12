// Proves the shipped zone ufmEnabled migration: statement order and never-false always; seed semantics on a real DB.
// DB cases run inside a rolled-back transaction and skip without DATABASE_URL.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261105170000_zone_ufm_enabled/migration.sql', import.meta.url),
  'utf8',
);
const NORMALISED_SQL = MIGRATION_SQL.replace(/\s+/g, ' ');

function positionOf(statement: string): number {
  const index = NORMALISED_SQL.indexOf(statement);
  if (index < 0) throw new Error(`statement not found in migration: ${statement}`);
  return index;
}

class Rollback extends Error {}

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

async function rolledBack(prisma: PrismaClient, body: (tx: Tx) => Promise<void>): Promise<void> {
  await prisma
    .$transaction(async (tx) => {
      await body(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

describe('zone ufmEnabled migration (static SQL)', () => {
  it('sets the lock timeout before adding the column, and adds the column before seeding it', () => {
    const lockTimeout = positionOf(`SET LOCAL lock_timeout = '5s'`);
    const addColumn = positionOf(`ALTER TABLE "Zone" ADD COLUMN "ufmEnabled"`);
    const seed = positionOf(`UPDATE "Zone"`);

    expect(lockTimeout).toBeLessThan(addColumn);
    expect(addColumn).toBeLessThan(seed);
  });

  it('never writes false, so it cannot clear a value an operator set', () => {
    expect(MIGRATION_SQL).not.toMatch(/SET\s+"ufmEnabled"\s*=\s*false/i);
  });
});

describe.skipIf(!connectionString)('zone ufmEnabled migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const unique = () => `zone-ufm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  async function fixtures(tx: Tx) {
    const org = await tx.organization.create({ data: { name: unique(), tenantType: 'DemandCustomer' } });
    const globalUfm =
      (await tx.tag.findFirst({ where: { slug: 'ufm', organizationId: null } })) ??
      (await tx.tag.create({ data: { name: unique(), slug: 'ufm' } }));
    const orgUfm = await tx.tag.create({ data: { name: unique(), slug: 'ufm', organizationId: org.id } });
    const otherGlobal = await tx.tag.create({ data: { name: unique(), slug: unique() } });

    const zone = (deleted = false) =>
      tx.zone.create({
        data: { name: unique(), organizationId: org.id, deletedAt: deleted ? new Date() : null },
      });
    const device = (zoneId: string, role: 'Bridge' | 'Server', deleted = false) =>
      tx.device.create({ data: { name: unique(), role, zoneId, deletedAt: deleted ? new Date() : null } });
    const tag = (tagId: string, objectId: string, objectType: 'DEVICE' | 'INTERFACE' = 'DEVICE') =>
      tx.tagAssignment.create({ data: { tagId, objectType, objectId } });

    return { globalUfm, orgUfm, otherGlobal, zone, device, tag };
  }

  it('flips only live zones with a live bridge carrying the global ufm device tag', async () => {
    let ufmByZone: Record<string, boolean> = {};

    await rolledBack(prisma, async (tx) => {
      const { globalUfm, orgUfm, otherGlobal, zone, device, tag } = await fixtures(tx);

      const a = await zone();
      await tag(globalUfm.id, (await device(a.id, 'Bridge')).id);
      const b = await zone();
      await tag(globalUfm.id, (await device(b.id, 'Server')).id);
      const c = await zone();
      await tag(globalUfm.id, (await device(c.id, 'Bridge', true)).id);
      const d = await zone();
      await tag(orgUfm.id, (await device(d.id, 'Bridge')).id);
      const e = await zone(true);
      await tag(globalUfm.id, (await device(e.id, 'Bridge')).id);
      const f = await zone();
      await device(f.id, 'Bridge');
      const h = await zone();
      const hBridge = await device(h.id, 'Bridge');
      await tag(otherGlobal.id, hBridge.id);
      await tag(globalUfm.id, hBridge.id, 'INTERFACE');

      await tx.$executeRawUnsafe(`ALTER TABLE "Zone" DROP COLUMN "ufmEnabled"`);
      await tx.$executeRawUnsafe(MIGRATION_SQL);

      const names: Record<string, string> = { [a.id]: 'A', [b.id]: 'B', [c.id]: 'C', [d.id]: 'D' };
      Object.assign(names, { [e.id]: 'E', [f.id]: 'F', [h.id]: 'H' });
      const rows = await tx.zone.findMany({
        where: { id: { in: Object.keys(names) } },
        select: { id: true, ufmEnabled: true },
      });
      ufmByZone = Object.fromEntries(rows.map((row) => [names[row.id], row.ufmEnabled]));
    });

    expect(ufmByZone).toEqual({ A: true, B: false, C: false, D: false, E: false, F: false, H: false });
  });

  it('keeps an already-set zone true and is a no-op on a second run of the seed', async () => {
    const seedStart = MIGRATION_SQL.indexOf('UPDATE "Zone"');
    expect(seedStart).toBeGreaterThan(0);
    const SEED_SQL = MIGRATION_SQL.slice(seedStart);

    let firstRun: Record<string, boolean> = {};
    let secondRun: Record<string, boolean> = {};

    await rolledBack(prisma, async (tx) => {
      const { globalUfm, zone, device, tag } = await fixtures(tx);
      const g = await zone();
      await tx.zone.update({ where: { id: g.id }, data: { ufmEnabled: true } });
      const aPrime = await zone();
      await tag(globalUfm.id, (await device(aPrime.id, 'Bridge')).id);

      const read = async () => {
        const rows = await tx.zone.findMany({
          where: { id: { in: [g.id, aPrime.id] } },
          select: { id: true, ufmEnabled: true },
        });
        return Object.fromEntries(rows.map((row) => [row.id === g.id ? 'G' : "A'", row.ufmEnabled]));
      };

      await tx.$executeRawUnsafe(SEED_SQL);
      firstRun = await read();
      await tx.$executeRawUnsafe(SEED_SQL);
      secondRun = await read();
    });

    expect(firstRun).toEqual({ G: true, "A'": true });
    expect(secondRun).toEqual(firstRun);
  });
});
