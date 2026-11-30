import { ActiveRecordRegistry, type ActiveRecordContext } from '@repo/active-record';
import { createPrismaClient, DeviceRole, DeviceStatus, type PrismaClient } from '@repo/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../__test__/fresh-database';
import { BaremetalRecord } from '../baremetal.record';

// The Active Servers search box promises "name, ID, IP, GPU, or zone"; IpAddress.address is inet, so this runs
// against migrated Postgres rather than a mocked client.
describe('BaremetalRecord.findPaginated search (real migrated Postgres)', () => {
  let database: FreshDatabase | undefined;
  let prisma: PrismaClient;
  let ctx: ActiveRecordContext | undefined;
  let targetId: string;
  let goneId: string;
  let orgId: string;

  const search = async (term: string, opts?: { decommissioned?: boolean }): Promise<string[]> => {
    const page = await BaremetalRecord.findPaginated({ page: 1, pageSize: 20, search: term }, opts);
    return page.data.map((device) => device.id);
  };

  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_server_search');
    prisma = createPrismaClient({ connectionString: database.url });
    ActiveRecordRegistry.configureForTest(prisma, () => ctx);

    const org = await prisma.organization.create({ data: { name: 'search-org', tenantType: 'SupplyCustomer' } });
    orgId = org.id;
    ctx = { organizationId: org.id, permissions: new Set(['device:read']) };
    const zoneA = await prisma.zone.create({ data: { name: 'sim-zone', organizationId: org.id } });
    const zoneB = await prisma.zone.create({ data: { name: 'other-zone', organizationId: org.id } });

    const mkServer = async (name: string, zoneId: string, dataIp: string, natIp: string, mgmtIp: string) => {
      const device = await prisma.device.create({
        data: { name, supplierId: org.id, zoneId, role: DeviceRole.Server, status: DeviceStatus.ACTIVE },
      });
      await prisma.server.create({ data: { deviceId: device.id } });
      const data = await prisma.interface.create({ data: { name: 'eth0', deviceId: device.id } });
      const mgmt = await prisma.interface.create({ data: { name: 'ipmi', deviceId: device.id, mgmtOnly: true } });
      const inside = await prisma.ipAddress.create({
        data: { address: dataIp, organizationId: org.id, interfaceId: data.id },
      });
      await prisma.ipAddress.create({ data: { address: natIp, organizationId: org.id, natInsideId: inside.id } });
      await prisma.ipAddress.create({ data: { address: mgmtIp, organizationId: org.id, interfaceId: mgmt.id } });
      return device.id;
    };

    targetId = await mkServer('cpu-1', zoneA.id, '10.20.0.10/24', '192.168.200.10/32', '10.99.0.1/24');
    const otherId = await mkServer('cpu-2', zoneB.id, '10.20.0.20/24', '192.168.200.20/32', '10.99.0.2/24');

    const deletedAt = new Date();
    const [targetData, targetMgmt] = await Promise.all(
      [false, true].map((mgmtOnly) =>
        prisma.interface.findFirstOrThrow({ where: { deviceId: targetId, mgmtOnly }, include: { ipAddresses: true } }),
      ),
    );
    const ip = (address: string, extra: { interfaceId?: string; natInsideId?: string; deletedAt?: Date }) =>
      prisma.ipAddress.create({ data: { address, organizationId: orgId, ...extra } });

    await ip('10.30.0.1/24', { interfaceId: targetData.id, deletedAt });
    const deadNic = await prisma.interface.create({ data: { name: 'eth9', deviceId: targetId, deletedAt } });
    await ip('10.30.0.2/24', { interfaceId: deadNic.id });
    await ip('192.168.230.3/32', { natInsideId: targetData.ipAddresses[0].id, deletedAt });
    const deadInside = await ip('10.30.0.4/24', { interfaceId: targetData.id, deletedAt });
    await ip('192.168.230.4/32', { natInsideId: deadInside.id });
    await ip('192.168.230.5/32', { natInsideId: targetMgmt.ipAddresses[0].id });
    const deadSlot = await ip('203.0.113.9/32', { deletedAt });
    await prisma.device.update({ where: { id: otherId }, data: { primaryIp4Id: deadSlot.id } });

    goneId = await mkServer('gone-1', zoneA.id, '10.40.0.1/24', '192.168.240.1/32', '10.99.0.4/24');
    await prisma.device.update({ where: { id: goneId }, data: { deletedAt } });

    const switchDevice = await prisma.device.create({
      data: {
        name: 'leaf-1',
        supplierId: orgId,
        zoneId: zoneA.id,
        role: DeviceRole.Switch,
        status: DeviceStatus.ACTIVE,
      },
    });
    const switchNic = await prisma.interface.create({ data: { name: 'swp1', deviceId: switchDevice.id } });
    await ip('10.60.0.1/24', { interfaceId: switchNic.id });

    // The rival supplier's address also contains the term '10.20.0.10'.
    const rival = await prisma.organization.create({ data: { name: 'rival-org', tenantType: 'SupplyCustomer' } });
    const rivalDevice = await prisma.device.create({
      data: { name: 'rival-1', supplierId: rival.id, role: DeviceRole.Server, status: DeviceStatus.ACTIVE },
    });
    await prisma.server.create({ data: { deviceId: rivalDevice.id } });
    const rivalNic = await prisma.interface.create({ data: { name: 'eth0', deviceId: rivalDevice.id } });
    await prisma.ipAddress.create({
      data: { address: '10.20.0.100/24', organizationId: rival.id, interfaceId: rivalNic.id },
    });
  }, 180_000);

  afterAll(async () => {
    ActiveRecordRegistry.configureForTest(prisma, null);
    await prisma?.$disconnect();
    await database?.drop();
  }, 60_000);

  it('finds a server by its name', async () => {
    expect(await search('cpu-1')).toEqual([targetId]);
  });

  it('finds a server by the NAT outside IPv4 its IP column shows', async () => {
    expect(await search('192.168.200.10')).toEqual([targetId]);
  });

  it('finds a server by its data interface IPv4', async () => {
    expect(await search('10.20.0.10')).toEqual([targetId]);
  });

  it('finds a server by its primary IPv4 slot', async () => {
    const slot = await prisma.ipAddress.create({
      data: { address: '203.0.113.7/32', organizationId: orgId },
    });
    await prisma.device.update({ where: { id: targetId }, data: { primaryIp4Id: slot.id } });
    expect(await search('203.0.113.7')).toEqual([targetId]);
  });

  it('finds a server by its primary IPv6 slot', async () => {
    const slot = await prisma.ipAddress.create({
      data: { address: '2001:db8:5231::7/128', organizationId: orgId },
    });
    await prisma.device.update({ where: { id: targetId }, data: { primaryIp6Id: slot.id } });
    expect(await search('2001:db8:5231::7')).toEqual([targetId]);
  });

  it("ignores another supplier's server whose address contains the term", async () => {
    expect(await search('10.20.0.10')).toEqual([targetId]);
    expect(await search('10.20.0.100')).toEqual([]);
  });

  it.each([
    ['a management interface address', '10.99.0.1'],
    ['a soft-deleted address', '10.30.0.1'],
    ['an address on a soft-deleted interface', '10.30.0.2'],
    ['a soft-deleted NAT outside address', '192.168.230.3'],
    ['a NAT outside whose inside address is soft-deleted', '192.168.230.4'],
    ['a NAT outside of a management address', '192.168.230.5'],
    ['a soft-deleted primary slot', '203.0.113.9'],
    ['a soft-deleted server', '10.40.0.1'],
    ['a non-server device', '10.60.0.1'],
  ])('does not match on %s', async (_case, term) => {
    expect(await search(term)).toEqual([]);
  });

  it('finds a decommissioned server by its address in the decommissioned view', async () => {
    expect(await search('10.40.0.1', { decommissioned: true })).toEqual([goneId]);
  });

  it('finds the servers of a zone by the zone name', async () => {
    expect(await search('sim-zone')).toEqual([targetId]);
    expect(await search('SIM-ZONE')).toEqual([targetId]);
  });

  it('lists nothing for an address no server carries', async () => {
    expect(await search('172.31.255.1')).toEqual([]);
  });
});
