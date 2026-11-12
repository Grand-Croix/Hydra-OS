// proves next_device_internal_name numbering (tombstones and any case count, malformed numbers skipped,
// prefixes stay separate) and its advisory-lock serialisation.
import { createPrismaClientOptions, PrismaClient } from '@repo/database';
import { assignInternalName } from '@repo/device-domain';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const connectionString = process.env.DATABASE_URL;

const ORG_ID = '55555555-5555-4555-8555-555555555555';
const ZONE_ID = '55555555-5555-4555-8555-5555555555a1';
const BARE_ZONE_ID = '55555555-5555-4555-8555-5555555555a2';
const SHORT_ZONE_ID = '55555555-5555-4555-8555-5555555555a3';
const SUFFIX = 'zz9q1';

describe.skipIf(!connectionString)('next_device_internal_name (integration, live DB)', () => {
  let prisma: PrismaClient;

  const next = async (prefix: string, zoneId = ZONE_ID) => {
    const [row] = await prisma.$queryRaw<Array<{ name: string | null }>>`
      SELECT next_device_internal_name(${zoneId}, ${prefix}) AS name`;
    return row.name;
  };

  beforeAll(async () => {
    prisma = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString ?? '' }));
    await prisma.organization.create({ data: { id: ORG_ID, name: 'name-fn-org', tenantType: 'SupplyCustomer' } });
    await prisma.zone.create({
      data: { id: ZONE_ID, name: 'name-fn-zone', organizationId: ORG_ID, uuidSuffix: SUFFIX },
    });
    await prisma.zone.create({ data: { id: BARE_ZONE_ID, name: 'name-fn-bare', organizationId: ORG_ID } });
    await prisma.zone.create({
      data: { id: SHORT_ZONE_ID, name: 'name-fn-short', organizationId: ORG_ID, uuidSuffix: 'q7' },
    });
    await prisma.device.createMany({
      data: [
        { name: 'a', zoneId: ZONE_ID, internalName: `gpu-0007-${SUFFIX}` },
        { name: 'b', zoneId: ZONE_ID, internalName: `gpu-0012-${SUFFIX}`, deletedAt: new Date() },
        { name: 'c', zoneId: ZONE_ID, internalName: `ns-leaf-compute-0040-${SUFFIX}` },
        { name: 'd', zoneId: ZONE_ID, internalName: `ns-leaf-0003-${SUFFIX}` },
        { name: 'f', zoneId: ZONE_ID, internalName: `PDU-0005-${SUFFIX}` },
        { name: 'g', zoneId: ZONE_ID, internalName: `gpu-00a1-${SUFFIX}` },
        { name: 'h', zoneId: ZONE_ID, internalName: `full-9999-${SUFFIX}` },
        { name: 'i', zoneId: SHORT_ZONE_ID, internalName: 'gpu-0003-q7' },
      ],
    });
  }, 60_000);

  afterAll(async () => {
    await prisma.device.deleteMany({ where: { name: 'zoneless', zoneId: null } });
    await prisma.device.deleteMany({ where: { zoneId: { in: [ZONE_ID, BARE_ZONE_ID, SHORT_ZONE_ID] } } });
    await prisma.zone.deleteMany({ where: { id: { in: [ZONE_ID, BARE_ZONE_ID, SHORT_ZONE_ID] } } });
    await prisma.organization.deleteMany({ where: { id: ORG_ID } });
    await prisma.$disconnect();
  }, 60_000);

  it('continues past the highest number, soft-deleted rows included', async () => {
    expect(await next('gpu')).toBe(`gpu-0013-${SUFFIX}`);
  });

  it('keeps hyphenated prefixes in separate sequences', async () => {
    expect(await next('ns-leaf')).toBe(`ns-leaf-0004-${SUFFIX}`);
    expect(await next('ns-leaf-compute')).toBe(`ns-leaf-compute-0041-${SUFFIX}`);
  });

  it('counts names regardless of case, matching the case-insensitive unique index', async () => {
    expect(await next('pdu')).toBe(`pdu-0006-${SUFFIX}`);
  });

  it("skips a malformed number instead of aborting the caller's transaction", async () => {
    expect(await next('gpu')).toBe(`gpu-0013-${SUFFIX}`);
  });

  it('starts a new prefix at 0001', async () => {
    expect(await next('storage')).toBe(`storage-0001-${SUFFIX}`);
  });

  it('reads the number after the prefix, whatever the zone suffix length', async () => {
    expect(await next('gpu', SHORT_ZONE_ID)).toBe('gpu-0004-q7');
  });

  it('refuses to go past 9999 rather than emit a five-digit number the next call would misread', async () => {
    await expect(next('full')).rejects.toThrow(/exhausted/);
  });

  it('yields null for a zone without a uuidSuffix so callers leave the device unnamed', async () => {
    expect(await next('gpu', BARE_ZONE_ID)).toBeNull();
  });

  it('rejects a second device holding a tombstone name, in any case', async () => {
    await expect(
      prisma.device.create({ data: { name: 'e', zoneId: ZONE_ID, internalName: `GPU-0012-${SUFFIX}` } }),
    ).rejects.toThrow();
  });

  describe('assignInternalName', () => {
    const nameOf = async (id: string) =>
      (await prisma.device.findUniqueOrThrow({ where: { id }, select: { internalName: true } })).internalName;

    it('stores the next generated name on an unnamed device', async () => {
      const { id } = await prisma.device.create({ data: { name: 'fresh', zoneId: ZONE_ID } });
      await assignInternalName(prisma, id, 'storage');
      expect(await nameOf(id)).toBe(`storage-0001-${SUFFIX}`);
    });

    it('never renames a device that already has a name', async () => {
      const { id } = await prisma.device.create({ data: { name: 'named', zoneId: ZONE_ID, internalName: 'keep-me' } });
      await assignInternalName(prisma, id, 'gpu');
      expect(await nameOf(id)).toBe('keep-me');
    });

    it('leaves a zoneless device or an omitted prefix unnamed', async () => {
      const zoneless = await prisma.device.create({ data: { name: 'zoneless' } });
      const noPrefix = await prisma.device.create({ data: { name: 'no-prefix', zoneId: ZONE_ID } });
      await assignInternalName(prisma, zoneless.id, 'gpu');
      await assignInternalName(prisma, noPrefix.id, undefined);
      expect([await nameOf(zoneless.id), await nameOf(noPrefix.id)]).toEqual([null, null]);
    });
  });

  it('serialises concurrent callers so two transactions never draw the same number', async () => {
    const [a, b] = [new Client(connectionString), new Client(connectionString)];
    await Promise.all([a.connect(), b.connect()]);
    try {
      const assign = async (c: Client) => {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO "Device" (id, name, "zoneId", "updatedAt") VALUES (gen_random_uuid(), 'race', $1, now()) RETURNING id`,
          [ZONE_ID],
        );
        const named = await c.query<{ internalName: string }>(
          `UPDATE "Device" SET "internalName" = next_device_internal_name("zoneId", 'cpu') WHERE id = $1 RETURNING "internalName"`,
          [rows[0].id],
        );
        return named.rows[0].internalName;
      };

      await a.query('BEGIN');
      const first = await assign(a);
      await b.query('BEGIN');
      const second = assign(b);
      await new Promise((r) => setTimeout(r, 200));
      await a.query('COMMIT');
      const secondName = await second;
      await b.query('COMMIT');

      expect([first, secondName]).toEqual([`cpu-0001-${SUFFIX}`, `cpu-0002-${SUFFIX}`]);
    } finally {
      await Promise.all([a.end(), b.end()]);
    }
  });
});
