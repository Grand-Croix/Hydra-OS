import { createPrismaClientOptions, RackFace, TagObjectType } from '@repo/database';
import { randomInt, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import path from 'path';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const connectionString = process.env.DATABASE_URL;
const RACK_ROLE_MIGRATION = path.resolve(
  __dirname,
  '../../../../../packages/database/prisma/migrations/20261009010000_rack_role_catalog_fk/migration.sql',
);

class RollbackBackfill extends Error {
  constructor(readonly slug: string | undefined) {
    super('rollback');
  }
}

describe.skipIf(!connectionString)('NetBox-native device, rack and circuit columns (integration, live DB)', () => {
  let prisma: PrismaClient;
  let organizationId: string;
  let zoneId: string;
  let providerId: string;
  let circuitTypeId: string;
  const tag = `it-netbox-cols-${randomUUID()}`;
  const deviceIds: string[] = [];
  const ipIds: string[] = [];

  const ipv4 = () => `198.${18 + randomInt(2)}.${randomInt(256)}.${randomInt(1, 255)}`;
  const ipv6 = () => `2001:db8:${randomInt(65536).toString(16)}::${randomInt(1, 65536).toString(16)}`;

  const createIp = async (address: string) => {
    const ip = await prisma.ipAddress.create({ data: { address, organizationId } });
    ipIds.push(ip.id);
    return ip;
  };

  const createDeviceWithIps = async () => {
    const [v4, v6, oob] = await Promise.all([createIp(ipv4()), createIp(ipv6()), createIp(ipv4())]);
    const device = await createDevice({ primaryIp4Id: v4.id, primaryIp6Id: v6.id, oobIpId: oob.id });
    return { device, v4, v6, oob };
  };

  const createDevice = async (data: { primaryIp4Id?: string; primaryIp6Id?: string; oobIpId?: string } = {}) => {
    const device = await prisma.device.create({ data: { name: `it-netbox-cols-${randomUUID()}`, zoneId, ...data } });
    deviceIds.push(device.id);
    return device;
  };

  beforeAll(async () => {
    prisma = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString! }));
    organizationId = (await prisma.organization.create({ data: { name: tag, tenantType: 'SupplyCustomer' } })).id;
    zoneId = (await prisma.zone.create({ data: { name: tag, organizationId } })).id;
    providerId = (await prisma.provider.create({ data: { name: tag, slug: tag } })).id;
    circuitTypeId = (await prisma.circuitType.create({ data: { name: tag, slug: tag } })).id;
  });

  afterAll(async () => {
    await prisma.deviceRackAssignment.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.ipAddress.deleteMany({ where: { id: { in: ipIds } } });
    await prisma.tag.deleteMany({ where: { organizationId } });
    await prisma.rack.deleteMany({ where: { zoneId } });
    await prisma.circuit.deleteMany({ where: { providerId } });
    await prisma.provider.deleteMany({ where: { id: providerId } });
    await prisma.circuitType.deleteMany({ where: { id: circuitTypeId } });
    await prisma.zone.deleteMany({ where: { id: zoneId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.$disconnect();
  });

  it('nests the primary IPv4, primary IPv6 and OOB IP summaries on a device read', async () => {
    const { device, v4, v6, oob } = await createDeviceWithIps();

    const read = await prisma.device.findUniqueOrThrow({
      where: { id: device.id },
      select: {
        primaryIp4: { select: { id: true, address: true } },
        primaryIp6: { select: { id: true, address: true } },
        oobIp: { select: { id: true, address: true } },
      },
    });

    expect(read).toEqual({
      primaryIp4: { id: v4.id, address: v4.address },
      primaryIp6: { id: v6.id, address: v6.address },
      oobIp: { id: oob.id, address: oob.address },
    });
  });

  it('resolves the device from each IP address back-relation', async () => {
    const { device, v4, v6, oob } = await createDeviceWithIps();
    const deviceSummary = { select: { id: true } };

    const reads = await prisma.ipAddress.findMany({
      where: { id: { in: [v4.id, v6.id, oob.id] } },
      select: {
        id: true,
        primaryIp4ForDevices: deviceSummary,
        primaryIp6ForDevices: deviceSummary,
        oobIpForDevices: deviceSummary,
      },
    });
    const byId = new Map(reads.map((r) => [r.id, r]));

    expect(byId.get(v4.id)?.primaryIp4ForDevices).toEqual([{ id: device.id }]);
    expect(byId.get(v6.id)?.primaryIp6ForDevices).toEqual([{ id: device.id }]);
    expect(byId.get(oob.id)?.oobIpForDevices).toEqual([{ id: device.id }]);
    expect(byId.get(v4.id)?.oobIpForDevices).toEqual([]);
  });

  it('allows an IP address to be primary for one device only', async () => {
    const v4 = await createIp(ipv4());
    await createDevice({ primaryIp4Id: v4.id });

    await expect(createDevice({ primaryIp4Id: v4.id })).rejects.toThrow();
  });

  it('lets a soft-deleted device release its primary IP to a live one', async () => {
    const v4 = await createIp(ipv4());
    const retired = await createDevice({ primaryIp4Id: v4.id });
    await prisma.device.update({ where: { id: retired.id }, data: { deletedAt: new Date() } });

    const live = await createDevice({ primaryIp4Id: v4.id });

    expect(live.primaryIp4Id).toBe(v4.id);
    await expect(createDevice({ primaryIp4Id: v4.id })).rejects.toThrow();
  });

  it('clears the device column when its IP address is deleted', async () => {
    const oob = await createIp(ipv4());
    const device = await createDevice({ oobIpId: oob.id });

    await prisma.ipAddress.delete({ where: { id: oob.id } });

    const read = await prisma.device.findUniqueOrThrow({ where: { id: device.id }, select: { oobIpId: true } });
    expect(read.oobIpId).toBeNull();
  });

  it('keeps several 0U devices on the same rack face next to positioned ones', async () => {
    const rack = await prisma.rack.create({ data: { name: tag, zoneId } });
    const [pduA, pduB, server, intruder] = await Promise.all([
      createDevice(),
      createDevice(),
      createDevice(),
      createDevice(),
    ]);

    await prisma.deviceRackAssignment.createMany({
      data: [
        { deviceId: pduA.id, rackId: rack.id, face: RackFace.REAR, heightU: 0, position: null },
        { deviceId: pduB.id, rackId: rack.id, face: RackFace.REAR, heightU: 0, position: null },
        { deviceId: server.id, rackId: rack.id, face: RackFace.REAR, heightU: 2, position: 10 },
      ],
    });

    const unpositioned = await prisma.deviceRackAssignment.findMany({
      where: { rackId: rack.id, position: null },
      select: { deviceId: true },
    });
    expect(unpositioned).toHaveLength(2);
    expect(unpositioned).toEqual(expect.arrayContaining([{ deviceId: pduA.id }, { deviceId: pduB.id }]));
    await expect(
      prisma.deviceRackAssignment.create({
        data: { deviceId: intruder.id, rackId: rack.id, face: RackFace.REAR, heightU: 1, position: 10 },
      }),
    ).rejects.toThrow();
  });

  it('rejects a unit position on a 0U assignment', async () => {
    const rack = await prisma.rack.create({ data: { name: `${tag}-0u`, zoneId } });
    const pdu = await createDevice();

    await expect(
      prisma.deviceRackAssignment.create({
        data: { deviceId: pdu.id, rackId: rack.id, face: RackFace.FRONT, heightU: 0, position: 1 },
      }),
    ).rejects.toThrow();
  });

  it('rejects a circuit termination on both a zone and a provider network', async () => {
    const network = await prisma.providerNetwork.create({ data: { name: `${tag}-both`, providerId } });

    await expect(
      prisma.circuit.create({
        data: {
          cid: `${tag}-both`,
          providerId,
          circuitTypeId,
          terminations: { create: { termSide: 'A', zoneId, providerNetworkId: network.id } },
        },
      }),
    ).rejects.toThrow();
  });

  it('links a circuit termination to a provider network and clears it when the network is deleted', async () => {
    const network = await prisma.providerNetwork.create({ data: { name: tag, providerId } });
    const circuit = await prisma.circuit.create({
      data: {
        cid: tag,
        providerId,
        circuitTypeId,
        terminations: { create: { termSide: 'Z', providerNetworkId: network.id } },
      },
      select: { terminations: { select: { id: true } } },
    });
    const terminationId = circuit.terminations[0]!.id;

    const linked = await prisma.providerNetwork.findUniqueOrThrow({
      where: { id: network.id },
      select: { terminations: { select: { id: true } } },
    });
    expect(linked.terminations).toEqual([{ id: terminationId }]);

    await prisma.providerNetwork.delete({ where: { id: network.id } });

    const termination = await prisma.circuitTermination.findUniqueOrThrow({
      where: { id: terminationId },
      select: { providerNetworkId: true },
    });
    expect(termination.providerNetworkId).toBeNull();
  });

  it('keeps a rack facility ID unique per zone while racks without one coexist', async () => {
    await prisma.rack.createMany({
      data: [
        { name: `${tag}-fac-a`, zoneId, facilityId: '15' },
        { name: `${tag}-fac-b`, zoneId },
        { name: `${tag}-fac-c`, zoneId },
      ],
    });

    await expect(prisma.rack.create({ data: { name: `${tag}-fac-d`, zoneId, facilityId: '15' } })).rejects.toThrow();
  });

  it('tags racks and circuits', async () => {
    const rack = await prisma.rack.create({ data: { name: `${tag}-tagged`, zoneId } });
    const circuit = await prisma.circuit.create({ data: { cid: `${tag}-tagged`, providerId, circuitTypeId } });
    const { id: tagId } = await prisma.tag.create({ data: { name: tag, organizationId } });

    await prisma.tagAssignment.createMany({
      data: [
        { tagId, objectType: TagObjectType.RACK, objectId: rack.id },
        { tagId, objectType: TagObjectType.CIRCUIT, objectId: circuit.id },
      ],
    });

    const assigned = await prisma.tagAssignment.findMany({ where: { tagId }, select: { objectType: true } });
    expect(assigned.map((a) => a.objectType).sort()).toEqual([TagObjectType.CIRCUIT, TagObjectType.RACK]);
  });

  it('links a rack to a rack role and clears it when the role is deleted', async () => {
    const role = await prisma.dcimRackRole.create({ data: { name: tag, slug: tag } });
    const rack = await prisma.rack.create({ data: { name: `${tag}-role`, zoneId, roleId: role.id } });

    const linked = await prisma.dcimRackRole.findUniqueOrThrow({
      where: { id: role.id },
      select: { racks: { select: { id: true } } },
    });
    expect(linked.racks).toEqual([{ id: rack.id }]);

    await prisma.dcimRackRole.delete({ where: { id: role.id } });

    const read = await prisma.rack.findUniqueOrThrow({ where: { id: rack.id }, select: { roleId: true } });
    expect(read.roleId).toBeNull();
  });

  it('backfills a legacy rack role enum value into the rack role catalog fk', async () => {
    const rack = await prisma.rack.create({ data: { name: `${tag}-legacy-role`, zoneId } });
    const backfill = readFileSync(RACK_ROLE_MIGRATION, 'utf8')
      .split(';')
      .map((statement) => statement.replace(/^--.*$/gm, '').trim())
      .filter((statement) => /^(INSERT INTO "DcimRackRole"|UPDATE "Rack")/.test(statement));
    expect(backfill).toHaveLength(2);

    const outcome = await prisma
      .$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          `CREATE TYPE "RackRole" AS ENUM ('COMPUTE', 'NETWORK', 'STORAGE', 'MIXED', 'POWER')`,
        );
        await tx.$executeRawUnsafe(`ALTER TABLE "Rack" ADD COLUMN "role" "RackRole"`);
        await tx.$executeRaw`UPDATE "Rack" SET "role" = 'STORAGE' WHERE "id" = ${rack.id}`;
        for (const statement of backfill) await tx.$executeRawUnsafe(statement);
        const read = await tx.rack.findUniqueOrThrow({
          where: { id: rack.id },
          select: { role: { select: { slug: true } } },
        });
        throw new RollbackBackfill(read.role?.slug);
      })
      .catch((error: unknown) => error);

    expect(outcome).toBeInstanceOf(RollbackBackfill);
    expect(outcome instanceof RollbackBackfill && outcome.slug).toBe('storage');
    const after = await prisma.rack.findUniqueOrThrow({ where: { id: rack.id }, select: { roleId: true } });
    expect(after.roleId).toBeNull();
  });
});
