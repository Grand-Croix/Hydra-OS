// Hub cable reads and writes against a real database (DATABASE_URL): a soft-deleted cable is gone for readers and
// frees its ports, and a switch decommission frees the far port of every cable it held.
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, type ActiveRecordContext } from '@repo/active-record';
import { CableSide, createPrismaClient, DeviceRole, type PrismaClient } from '@repo/database';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DeviceContextBuilder } from '../../../devices/device-context/device-context.builder';
import { SwitchRecord } from '../../switch/switch.record';
import { CableRecord } from '../cable.record';
import { deleteUncabledPorts } from '../port-delete';

const connectionString = process.env.DATABASE_URL;

const PERMISSIONS = ['dcim:read', 'dcim:create', 'dcim:update', 'dcim:delete', 'device:read', 'device:delete'];

describe.skipIf(!connectionString)('hub cable soft delete (integration, live DB)', () => {
  let prisma: PrismaClient;
  let orgId: string;
  let ctx: ActiveRecordContext | undefined;
  const deviceIds: string[] = [];

  const device = async (name: string, role: DeviceRole | null = null) => {
    const row = await prisma.device.create({ data: { name: `${name}-${randomUUID()}`, supplierId: orgId, role } });
    deviceIds.push(row.id);
    return row.id;
  };
  const iface = async (deviceId: string, name: string) =>
    (await prisma.interface.create({ data: { deviceId, name } })).id;
  const ends = (a: string, b: string) => [
    { cableSide: CableSide.A, terminationType: 'INTERFACE' as const, terminationId: a },
    { cableSide: CableSide.B, terminationType: 'INTERFACE' as const, terminationId: b },
  ];
  const rawCable = async (a: string, b: string, deletedAt: Date | null = null) =>
    (await prisma.cable.create({ data: { deletedAt, terminations: { create: ends(a, b) } } })).id;

  beforeAll(async () => {
    prisma = createPrismaClient({ connectionString: connectionString! });
    ActiveRecordRegistry.configureForTest(prisma, () => ctx);
    orgId = (
      await prisma.organization.create({
        data: { name: `cable-soft-delete-${randomUUID()}`, tenantType: 'SupplyCustomer' },
      })
    ).id;
    ctx = { organizationId: orgId, permissions: new Set(PERMISSIONS) };
  });

  afterAll(async () => {
    const ports = await prisma.interface.findMany({ where: { deviceId: { in: deviceIds } }, select: { id: true } });
    const terminations = await prisma.cableTermination.findMany({
      where: { terminationId: { in: ports.map((port) => port.id) } },
      select: { cableId: true },
    });
    await prisma.cable.deleteMany({ where: { id: { in: terminations.map((t) => t.cableId) } } });
    await prisma.interface.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.switch.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.job.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    ActiveRecordRegistry.configureForTest(prisma, null);
    await prisma.$disconnect();
  });

  describe('readers', () => {
    let server: string;
    let eth0: string;
    let eth1: string;
    let live: string;
    let dead: string;

    beforeAll(async () => {
      server = await device('reader-server');
      const leaf = await device('reader-leaf');
      eth0 = await iface(server, 'eth0');
      eth1 = await iface(server, 'eth1');
      live = await rawCable(eth0, await iface(leaf, 'swp1'));
      dead = await rawCable(eth1, await iface(leaf, 'swp2'), new Date());
    });

    it('lists and reads only the live cable, in the supplier and the admin scope', async () => {
      for (const supplierId of [orgId, undefined]) {
        const page = await CableRecord.listPaginated({ deviceId: server, page: 1, pageSize: 50 }, supplierId);
        expect(page.data.map((record) => record.data.id)).toEqual([live]);
        await expect(CableRecord.findByIdOrThrow(live, supplierId)).resolves.toBeDefined();
        await expect(CableRecord.findByIdOrThrow(dead, supplierId)).rejects.toThrow(NotFoundException);
      }
    });

    it('renders only the interface on the live cable as cabled in the device context', async () => {
      const context = await new DeviceContextBuilder(prisma as never).build(server);
      expect(context.cabledInterfaceIds).toEqual([eth0]);
    });

    it('lets a port held only by a soft-deleted cable take a new cable', async () => {
      const spare = await iface(await device('reader-spare'), 'eth9');
      const created = await CableRecord.createWithTerminations({ terminations: ends(eth1, spare) }, orgId);
      expect(created.data.id).toBeDefined();
    });
  });

  it('answers the second of two concurrent creates on one free port with a 409', async () => {
    const port = await iface(await device('race-leaf'), 'swp1');
    const [a, b] = [await iface(await device('race-a'), 'eth0'), await iface(await device('race-b'), 'eth0')];

    const results = await Promise.allSettled([
      CableRecord.createWithTerminations({ terminations: ends(a, port) }, orgId),
      CableRecord.createWithTerminations({ terminations: ends(b, port) }, orgId),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const [rejected] = results.filter((result) => result.status === 'rejected');
    expect(rejected?.reason).toBeInstanceOf(ConflictException);
    expect(await prisma.cableTermination.count({ where: { terminationId: port, cable: { deletedAt: null } } })).toBe(1);
  });

  it("decommissioning a switch soft-deletes its cables, freeing the server port for the switch's replacement", async () => {
    const leaf = await device('decom-leaf', DeviceRole.Switch);
    await prisma.switch.create({ data: { deviceId: leaf } });
    const swp1 = await iface(leaf, 'swp1');
    const eth0 = await iface(await device('decom-server'), 'eth0');
    const original = await CableRecord.createWithTerminations({ terminations: ends(eth0, swp1) }, orgId);

    await SwitchRecord.decommissionByDeviceId(leaf);

    await expect(CableRecord.findByIdOrThrow(original.data.id, orgId)).rejects.toThrow(NotFoundException);
    const replacement = await iface(await device('decom-replacement-leaf'), 'swp1');
    await expect(
      CableRecord.createWithTerminations({ terminations: ends(eth0, replacement) }, orgId),
    ).resolves.toBeDefined();
  });

  it('deletes a port whose only cable is soft-deleted, and still refuses one with a live cable', async () => {
    const freed = await iface(await device('delete-guard-server'), 'eth0');
    const held = await iface(await device('delete-guard-held'), 'eth0');
    const peer = await device('delete-guard-peer');
    await rawCable(freed, await iface(peer, 'eth0'), new Date());
    await rawCable(held, await iface(peer, 'eth1'));

    await deleteUncabledPorts('INTERFACE', [freed], (tx) => tx.interface.delete({ where: { id: freed } }));
    await expect(
      deleteUncabledPorts('INTERFACE', [held], (tx) => tx.interface.delete({ where: { id: held } })),
    ).rejects.toThrow(ConflictException);

    expect(await prisma.interface.count({ where: { id: { in: [freed, held] } } })).toBe(1);
  });
});
