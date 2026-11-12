import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, isUniqueViolation, type Prisma, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261104180000_gateway_unique_prefix_ip_vrf/migration.sql', import.meta.url),
  'utf8',
);

const INDEX_NAME = 'Gateway_prefixId_gatewayIpId_vrfId_key';
const LOCK_NOT_AVAILABLE = '55P03';
const SEEDED_AT = new Date('2026-01-01T00:00:00.000Z');
const T1 = new Date('2026-01-02T00:00:00.000Z');
const T2 = new Date('2026-01-03T00:00:00.000Z');

class Rollback extends Error {}

interface Fixture {
  organizationId: string;
  vrfA: string;
  vrfB: string;
  prefixId: string;
  ip1: string;
  ip2: string;
}

interface SeedGateway {
  id: string;
  ipId: string;
  vrfId: string | null;
  createdAt: Date;
  routingPriority: number | null;
}

type Snapshot = { id: string; routingPriority: number | null; updatedAt: Date }[];

async function seedFixture(db: Prisma.TransactionClient | PrismaClient, cidr: string): Promise<Fixture> {
  const organization = await db.organization.create({
    data: { name: `it-gateway-unique-${randomUUID()}`, tenantType: 'SupplyCustomer' },
  });
  const organizationId = organization.id;
  const vrfA = (await db.vrf.create({ data: { name: `vrf-a-${randomUUID().slice(0, 8)}`, organizationId } })).id;
  const vrfB = (await db.vrf.create({ data: { name: `vrf-b-${randomUUID().slice(0, 8)}`, organizationId } })).id;
  const prefixId = randomUUID();
  await db.$executeRawUnsafe(
    `INSERT INTO "Prefix" ("id", "prefix", "organizationId", "updatedAt") VALUES ($1, $2::cidr, $3, now())`,
    prefixId,
    cidr,
    organizationId,
  );
  const base = cidr.split('/')[0]!.split('.').slice(0, 3).join('.');
  const ip1 = (await db.ipAddress.create({ data: { address: `${base}.1/24`, organizationId } })).id;
  const ip2 = (await db.ipAddress.create({ data: { address: `${base}.2/24`, organizationId } })).id;
  return { organizationId, vrfA, vrfB, prefixId, ip1, ip2 };
}

async function cleanupFixture(db: PrismaClient, fixture: Fixture): Promise<void> {
  await db.gateway.deleteMany({ where: { prefixId: fixture.prefixId } });
  await db.ipAddress.deleteMany({ where: { id: { in: [fixture.ip1, fixture.ip2] } } });
  await db.$executeRawUnsafe(`DELETE FROM "Prefix" WHERE "id" = $1`, fixture.prefixId);
  await db.vrf.deleteMany({ where: { id: { in: [fixture.vrfA, fixture.vrfB] } } });
  await db.organization.delete({ where: { id: fixture.organizationId } });
}

async function insertGateways(tx: Prisma.TransactionClient, prefixId: string, rows: SeedGateway[]): Promise<void> {
  for (const row of rows) {
    await tx.$executeRawUnsafe(
      `INSERT INTO "Gateway" ("id", "routingPriority", "vrfId", "gatewayIpId", "prefixId", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      row.id,
      row.routingPriority,
      row.vrfId,
      row.ipId,
      prefixId,
      row.createdAt,
      SEEDED_AT,
    );
  }
}

function snapshot(tx: Prisma.TransactionClient, prefixId: string): Promise<Snapshot> {
  return tx.gateway.findMany({
    where: { prefixId },
    select: { id: true, routingPriority: true, updatedAt: true },
    orderBy: { id: 'asc' },
  });
}

describe.skipIf(!connectionString)('gateway unique prefix, ip and vrf migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function replay<T>(
    seed: (tx: Prisma.TransactionClient) => Promise<void>,
    after: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await replayOnce(seed, after);
      } catch (error) {
        if (attempt === 50 || !String(error).includes(LOCK_NOT_AVAILABLE)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }

  async function replayOnce<T>(
    seed: (tx: Prisma.TransactionClient) => Promise<void>,
    after: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    let result: T | undefined;
    await prisma
      .$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe(`LOCK TABLE "Gateway" IN ACCESS EXCLUSIVE MODE NOWAIT`);
          await tx.$executeRawUnsafe(`DROP INDEX "${INDEX_NAME}"`);
          await seed(tx);
          await tx.$executeRawUnsafe(MIGRATION_SQL);
          result = await after(tx);
          throw new Rollback();
        },
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (!(error instanceof Rollback)) throw error;
      });
    if (result === undefined) throw new Error('replay produced no result');
    return result;
  }

  it('folds each duplicate group into its oldest row and leaves every other row untouched', async () => {
    const suffix = randomUUID().slice(2);
    const ids = {
      A: `0a${suffix}`,
      B: `0b${suffix}`,
      C: `fc${suffix}`,
      D: `fd${suffix}`,
      E: `0e${suffix}`,
      F: randomUUID(),
      G: randomUUID(),
      H: randomUUID(),
      I: randomUUID(),
    };
    let prefixId = '';

    const survivors = await replay(
      async (tx) => {
        const f = await seedFixture(tx, '10.251.0.0/24');
        prefixId = f.prefixId;
        await insertGateways(tx, f.prefixId, [
          { id: ids.A, ipId: f.ip1, vrfId: null, createdAt: T2, routingPriority: 10 },
          { id: ids.B, ipId: f.ip1, vrfId: null, createdAt: T2, routingPriority: 20 },
          { id: ids.C, ipId: f.ip1, vrfId: null, createdAt: T1, routingPriority: 100 },
          { id: ids.D, ipId: f.ip1, vrfId: f.vrfA, createdAt: T1, routingPriority: null },
          { id: ids.E, ipId: f.ip1, vrfId: f.vrfA, createdAt: T1, routingPriority: 100 },
          { id: ids.H, ipId: f.ip2, vrfId: f.vrfA, createdAt: T1, routingPriority: 5 },
          { id: ids.I, ipId: f.ip2, vrfId: f.vrfA, createdAt: T2, routingPriority: 50 },
          { id: ids.F, ipId: f.ip1, vrfId: f.vrfB, createdAt: T2, routingPriority: 3 },
          { id: ids.G, ipId: f.ip2, vrfId: null, createdAt: T2, routingPriority: null },
        ]);
      },
      (tx) => snapshot(tx, prefixId),
    );

    const byId = new Map(survivors.map((row) => [row.id, row]));
    expect([...byId.keys()].sort()).toEqual([ids.C, ids.E, ids.F, ids.G, ids.H].sort());
    expect(byId.get(ids.C)?.routingPriority).toBe(10);
    expect(byId.get(ids.C)?.updatedAt).not.toEqual(SEEDED_AT);
    expect(byId.get(ids.E)?.routingPriority).toBeNull();
    expect(byId.get(ids.E)?.updatedAt).not.toEqual(SEEDED_AT);
    expect(byId.get(ids.H)).toEqual({ id: ids.H, routingPriority: 5, updatedAt: SEEDED_AT });
    expect(byId.get(ids.F)).toEqual({ id: ids.F, routingPriority: 3, updatedAt: SEEDED_AT });
    expect(byId.get(ids.G)).toEqual({ id: ids.G, routingPriority: null, updatedAt: SEEDED_AT });
  });

  it('changes nothing when run again and keeps one COALESCE index', async () => {
    let prefixId = '';

    const { first, second, indexes } = await replay(
      async (tx) => {
        const f = await seedFixture(tx, '10.251.0.0/24');
        prefixId = f.prefixId;
        await insertGateways(tx, f.prefixId, [
          { id: randomUUID(), ipId: f.ip1, vrfId: null, createdAt: T1, routingPriority: 100 },
          { id: randomUUID(), ipId: f.ip1, vrfId: null, createdAt: T2, routingPriority: 10 },
          { id: randomUUID(), ipId: f.ip2, vrfId: f.vrfA, createdAt: T1, routingPriority: null },
        ]);
      },
      async (tx) => {
        const first = await snapshot(tx, prefixId);
        await tx.$executeRawUnsafe(MIGRATION_SQL);
        const second = await snapshot(tx, prefixId);
        const indexes = await tx.$queryRawUnsafe<{ indexdef: string }[]>(
          `SELECT indexdef FROM pg_indexes WHERE indexname = $1`,
          INDEX_NAME,
        );
        return { first, second, indexes };
      },
    );

    expect(first).toHaveLength(2);
    expect(second).toEqual(first);
    expect(indexes).toHaveLength(1);
    expect(indexes[0]?.indexdef).toContain('UNIQUE INDEX');
    expect(indexes[0]?.indexdef).toContain('COALESCE("vrfId"');
  });

  it('rejects a second gateway for the same prefix, IP and VRF, no VRF included, but not in another VRF', async () => {
    const f = await seedFixture(prisma, '10.252.0.0/24');
    const create = (vrfId: string | null) =>
      prisma.gateway.create({ data: { prefixId: f.prefixId, gatewayIpId: f.ip1, vrfId } });
    const uniqueViolation = (write: Promise<unknown>) =>
      write.then(
        () => false,
        (error: unknown) => isUniqueViolation(error),
      );

    try {
      await create(null);
      expect(await uniqueViolation(create(null))).toBe(true);
      await create(f.vrfA);
      expect(await uniqueViolation(create(f.vrfA))).toBe(true);
      await create(f.vrfB);
      expect(await prisma.gateway.count({ where: { prefixId: f.prefixId } })).toBe(3);
    } finally {
      await cleanupFixture(prisma, f);
    }
  });

  it('aborts and names a foreign key that points into Gateway', async () => {
    await expect(
      replay(
        async (tx) => {
          await tx.$executeRawUnsafe(`CREATE TABLE gateway_fk_probe (gateway_id text REFERENCES "Gateway"(id))`);
        },
        async () => true,
      ),
    ).rejects.toThrow(/re-point these foreign keys[\s\S]*gateway_fk_probe/);
  });
});
