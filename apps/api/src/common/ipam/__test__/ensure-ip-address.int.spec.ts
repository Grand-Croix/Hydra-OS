import { createPrismaClient, DeviceRole, type PrismaClient } from '@repo/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../../__test__/fresh-database';
import { ensureIpAddress } from '../ensure-ip-address';

// Proves ensureIpAddress scopes host matching to the zone's prefix VRF on migrated Postgres; tests share seeded
// rows and run in order.
describe.skipIf(!process.env.DATABASE_URL).sequential('ensureIpAddress VRF scoping (real migrated Postgres)', () => {
  let database: FreshDatabase | undefined;
  let prisma: PrismaClient;
  let orgId: string;
  let zoneA: string;
  let zoneB: string;
  let vrfA: string;
  let vrfB: string;
  const da1 = { deviceId: '', interfaceId: '' };
  const da2 = { deviceId: '', interfaceId: '' };
  const db1 = { deviceId: '', interfaceId: '' };

  const insertPrefix = (cidr: string, zoneId: string, vrfId: string | null) =>
    prisma.$executeRaw`
      INSERT INTO "Prefix" (id, prefix, "updatedAt", "organizationId", "zoneId", "vrfId")
      VALUES (gen_random_uuid()::text, ${cidr}::cidr, now(), ${orgId}, ${zoneId}, ${vrfId})
    `;

  const liveRows = (host: string) =>
    prisma.$queryRaw<Array<{ vrfId: string | null; interfaceId: string | null }>>`
      SELECT "vrfId", "interfaceId" FROM "IpAddress"
      WHERE "organizationId" = ${orgId} AND "deletedAt" IS NULL AND host(address) = ${host}
    `;

  const ensure = (target: { deviceId: string; interfaceId: string }, address: string, zoneId: string | null) =>
    ensureIpAddress(prisma, { address, ...target, organizationId: orgId, zoneId });

  const seedIp = (address: string, vrfId: string | null, interfaceId: string | null) =>
    prisma.ipAddress.create({ data: { address, organizationId: orgId, vrfId, interfaceId } });

  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_ensure_ip');
    prisma = createPrismaClient({ connectionString: database.url });

    orgId = (await prisma.organization.create({ data: { name: 'ensure-ip-org', tenantType: 'SupplyCustomer' } })).id;
    zoneA = (await prisma.zone.create({ data: { name: 'zone-a', organizationId: orgId } })).id;
    zoneB = (await prisma.zone.create({ data: { name: 'zone-b', organizationId: orgId } })).id;
    vrfA = (await prisma.vrf.create({ data: { name: 'vrf-a', organizationId: orgId } })).id;
    vrfB = (await prisma.vrf.create({ data: { name: 'vrf-b', organizationId: orgId } })).id;

    await insertPrefix('10.3.0.0/24', zoneA, vrfA);
    await insertPrefix('10.3.0.0/24', zoneB, vrfB);
    await insertPrefix('10.0.0.0/8', zoneA, null);
    await insertPrefix('10.4.0.0/24', zoneA, vrfA);
    await insertPrefix('10.4.0.0/24', zoneA, null);

    const mkDevice = async (target: { deviceId: string; interfaceId: string }, name: string, zoneId: string) => {
      const device = await prisma.device.create({
        data: { name, supplierId: orgId, zoneId, role: DeviceRole.Server },
      });
      const iface = await prisma.interface.create({ data: { name: 'eth0', deviceId: device.id } });
      target.deviceId = device.id;
      target.interfaceId = iface.id;
    };
    await mkDevice(da1, 'da1', zoneA);
    await mkDevice(da2, 'da2', zoneA);
    await mkDevice(db1, 'db1', zoneB);
  }, 180_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.drop();
  }, 60_000);

  it('takes the VRF of the most specific zone prefix', async () => {
    expect(await ensure(da1, '10.3.0.5/24', zoneA)).toBe('created');
    expect(await liveRows('10.3.0.5')).toEqual([{ vrfId: vrfA, interfaceId: da1.interfaceId }]);
  });

  it('lets the same host live once per VRF', async () => {
    expect(await ensure(db1, '10.3.0.5/24', zoneB)).toBe('created');
    const vrfs = (await liveRows('10.3.0.5')).map((row) => row.vrfId);
    expect(vrfs.sort()).toEqual([vrfA, vrfB].sort());
  });

  it('still refuses a host held by another device in the same VRF', async () => {
    expect(await ensure(da2, '10.3.0.5/24', zoneA)).toBe('assigned-elsewhere');
    expect(await liveRows('10.3.0.5')).toHaveLength(2);
  });

  it("treats a legacy no-VRF row on a same-zone device as that zone's address", async () => {
    await seedIp('10.3.0.9/24', null, da1.interfaceId);
    expect(await ensure(da2, '10.3.0.9/24', zoneA)).toBe('assigned-elsewhere');
    expect(await liveRows('10.3.0.9')).toHaveLength(1);
  });

  it("reuses the device's own row whatever its VRF", async () => {
    await seedIp('10.3.0.10/24', vrfB, da1.interfaceId);
    expect(await ensure(da1, '10.3.0.10/24', zoneA)).toBe('unchanged');
    expect(await liveRows('10.3.0.10')).toHaveLength(1);
  });

  it('a zoneless caller still conflicts on a no-VRF host in the org', async () => {
    expect(await ensure(db1, '10.3.0.9/24', null)).toBe('assigned-elsewhere');
  });

  it('attaches an unattached no-VRF row in a VRF zone instead of duplicating it', async () => {
    await seedIp('10.3.0.20/24', null, null);
    expect(await ensure(da2, '10.3.0.20/24', zoneA)).toBe('attached');
    expect(await liveRows('10.3.0.20')).toEqual([{ vrfId: null, interfaceId: da2.interfaceId }]);
  });

  it('prefers the no-VRF prefix at equal length', async () => {
    expect(await ensure(da1, '10.4.0.5/24', zoneA)).toBe('created');
    expect(await liveRows('10.4.0.5')).toEqual([{ vrfId: null, interfaceId: da1.interfaceId }]);
  });

  it("prefers the device's own row over another device's same-VRF row", async () => {
    await seedIp('10.3.0.30/24', vrfA, da2.interfaceId);
    await seedIp('10.3.0.30/24', vrfB, da1.interfaceId);
    expect(await ensure(da1, '10.3.0.30/24', zoneA)).toBe('unchanged');
  });
});
