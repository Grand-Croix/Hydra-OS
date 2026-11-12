// Real-DB proof (DATABASE_URL) that a soft-deleted cable is gone for every device-domain reader, and that the end and
// device locks keep concurrent writers and decommissions from leaving two live cables on a port or one on a dead device.
import {
  type CableTerminationType,
  createPrismaClient,
  ownedCableIds,
  Prisma,
  type PrismaClient,
} from '@repo/database';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listCablePage } from '../cable-ends.query';
import { resolveFarEnds } from '../cable-far-end.query';
import { traceCable } from '../cable-trace.query';
import {
  cableEndsLive,
  findHeldCableEnd,
  lockCableEnds,
  softDeleteDeviceCables,
  withCableEndLocks,
} from '../cable-write';
import { listConnectionPage } from '../connection.query';
import { deviceCableCounts } from '../device-core.query';
import { countConnectedPatchPortCables } from '../patch-port-cables.query';
import { loadPduPowerUtilization } from '../pdu-power-utilization';
import { INTERFACE_TABLE, portCablePredicates } from '../port-page.query';
import { zoneInventory } from '../zone-inventory.query';

const connectionString = process.env.DATABASE_URL;

type End = { terminationType: CableTerminationType; terminationId: string };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const settle = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

describe.skipIf(!connectionString)('cable soft delete (real DB)', () => {
  let prisma: PrismaClient;
  const deviceIds: string[] = [];
  let orgId: string;
  let zoneId: string;

  const device = async (name: string) => {
    const row = await prisma.device.create({
      data: { name: `${name}-${randomUUID()}`, supplierId: orgId, zoneId },
    });
    deviceIds.push(row.id);
    return row.id;
  };
  const iface = async (deviceId: string, name: string) =>
    (await prisma.interface.create({ data: { deviceId, name } })).id;
  const cable = async (a: End, b: End, deletedAt: Date | null = null) =>
    (
      await prisma.cable.create({
        data: {
          deletedAt,
          terminations: {
            create: [
              { cableSide: 'A', ...a },
              { cableSide: 'B', ...b },
            ],
          },
        },
      })
    ).id;
  const ifaceEnd = (terminationId: string): End => ({ terminationType: 'INTERFACE', terminationId });

  const retry = () => new Error('retry');

  const createCable = (ends: [End, End], options: { hold?: Promise<void>; reached?: () => void } = {}) =>
    withCableEndLocks(
      prisma,
      ends,
      async (tx) => {
        if (!(await cableEndsLive(tx, ends))) throw new Error('dead end');
        if (await findHeldCableEnd(tx, ends)) throw new Error('port in use');
        options.reached?.();
        await options.hold;
        return tx.cable.create({
          data: {
            terminations: {
              create: [
                { cableSide: 'A', ...ends[0] },
                { cableSide: 'B', ...ends[1] },
              ],
            },
          },
        });
      },
      retry,
    );

  const decommission = (deviceId: string, options: { hold?: Promise<void>; reached?: () => void } = {}) =>
    prisma.$transaction(
      async (tx) => {
        await tx.device.update({ where: { id: deviceId }, data: { deletedAt: new Date() } });
        options.reached?.();
        await options.hold;
        await softDeleteDeviceCables(tx, [deviceId]);
      },
      { timeout: 15_000 },
    );

  const liveCablesOn = (end: End) => prisma.cableTermination.count({ where: { ...end, cable: { deletedAt: null } } });

  beforeAll(async () => {
    prisma = createPrismaClient({ connectionString: connectionString! });
    const org = await prisma.organization.create({
      data: { name: `cable-soft-delete-${randomUUID()}`, tenantType: 'DemandCustomer' },
    });
    orgId = org.id;
    zoneId = (await prisma.zone.create({ data: { name: `zone-${randomUUID()}`, organizationId: orgId } })).id;
  });

  afterAll(async () => {
    const ports = await prisma.interface.findMany({ where: { deviceId: { in: deviceIds } }, select: { id: true } });
    const others = await Promise.all([
      prisma.powerPort.findMany({ where: { deviceId: { in: deviceIds } }, select: { id: true } }),
      prisma.powerOutlet.findMany({ where: { deviceId: { in: deviceIds } }, select: { id: true } }),
      prisma.frontPort.findMany({ where: { deviceId: { in: deviceIds } }, select: { id: true } }),
      prisma.rearPort.findMany({ where: { deviceId: { in: deviceIds } }, select: { id: true } }),
    ]);
    const portIds = [...ports, ...others.flat()].map((row) => row.id);
    const terminations = await prisma.cableTermination.findMany({
      where: { terminationId: { in: portIds } },
      select: { cableId: true },
    });
    await prisma.cable.deleteMany({ where: { id: { in: terminations.map((t) => t.cableId) } } });
    await prisma.frontPort.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.rearPort.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.powerOutlet.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.powerPort.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.interface.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.zone.deleteMany({ where: { id: zoneId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  describe('readers', () => {
    let server: string;
    let pdu: string;
    let panel: string;
    let eth0: string;
    let eth1: string;
    let psu2: string;
    let live: string;
    let livePower: string;
    let deadPatch: string;
    let deadPower: string;
    const deletedAt = new Date('2026-01-02T03:04:05Z');

    beforeAll(async () => {
      server = await device('reader-server');
      const leaf = await device('reader-leaf');
      pdu = await device('reader-pdu');
      panel = await device('reader-panel');
      eth0 = await iface(server, 'eth0');
      eth1 = await iface(server, 'eth1');
      const swp1 = await iface(leaf, 'swp1');
      const psu1 = (await prisma.powerPort.create({ data: { deviceId: server, name: 'psu1', allocatedDraw: 100 } })).id;
      psu2 = (await prisma.powerPort.create({ data: { deviceId: server, name: 'psu2', allocatedDraw: 500 } })).id;
      const inlet = (await prisma.powerPort.create({ data: { deviceId: pdu, name: 'inlet', maximumDraw: 1000 } })).id;
      const outlet1 = (
        await prisma.powerOutlet.create({
          data: { deviceId: pdu, name: 'o1', powerPortId: inlet, description: 'Feed A' },
        })
      ).id;
      const outlet2 = (
        await prisma.powerOutlet.create({
          data: { deviceId: pdu, name: 'o2', powerPortId: inlet, description: 'Feed B' },
        })
      ).id;
      const rear = (await prisma.rearPort.create({ data: { deviceId: panel, name: 'r1', type: 'LC', positions: 1 } }))
        .id;
      const front = (
        await prisma.frontPort.create({
          data: { deviceId: panel, name: 'f1', type: 'LC', rearPortId: rear, rearPortPosition: 1 },
        })
      ).id;

      live = await cable(ifaceEnd(eth0), ifaceEnd(swp1));
      livePower = await cable(
        { terminationType: 'POWER_PORT', terminationId: psu1 },
        { terminationType: 'POWER_OUTLET', terminationId: outlet1 },
      );
      deadPatch = await cable(ifaceEnd(eth1), { terminationType: 'FRONT_PORT', terminationId: front }, deletedAt);
      deadPower = await cable(
        { terminationType: 'POWER_PORT', terminationId: psu2 },
        { terminationType: 'POWER_OUTLET', terminationId: outlet2 },
        deletedAt,
      );
    });

    const pageIds = (page: { data: Array<{ id: string }> }) => page.data.map((row) => row.id);

    it('lists only live cables in the admin and the supplier scope', async () => {
      for (const supplierId of [null, orgId]) {
        const ids = pageIds(await listCablePage(prisma, supplierId, { deviceId: server, pageSize: 50 }, (row) => row));
        expect(ids.sort()).toEqual([live, livePower].sort());
      }
    });

    it('lists only live cables as connections', async () => {
      const power = await listConnectionPage(prisma, null, 'power', { deviceId: server, pageSize: 50 }, (row) => row);
      const network = await listConnectionPage(prisma, null, 'interface', { deviceId: server }, (row) => row);
      expect(pageIds(power)).toEqual([livePower]);
      expect(pageIds(network)).toEqual([live]);
    });

    it('gives a port held only by a soft-deleted cable no far end', async () => {
      const farEnds = await resolveFarEnds(prisma, [ifaceEnd(eth0), ifaceEnd(eth1)], { supplierId: null });
      expect(farEnds(ifaceEnd(eth0))?.cable.id).toBe(live);
      expect(farEnds(ifaceEnd(eth1))).toBeUndefined();
    });

    it('does not count a port held only by a soft-deleted cable as cabled on the port page', async () => {
      const rows = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT p.id FROM "Interface" p WHERE p."deviceId" = ${server} AND ${portCablePredicates(INTERFACE_TABLE).cabled}`;
      expect(rows.map((row) => row.id)).toEqual([eth0]);
    });

    it('traces a port held only by a soft-deleted cable as not cabled', async () => {
      const trace = await traceCable(prisma, null, { type: 'INTERFACE', id: eth1 });
      expect(trace).toMatchObject({ stopReason: 'notCabled', segments: [] });
    });

    it('counts only live cables per device, on patch ports and in the zone', async () => {
      const counts = await deviceCableCounts(prisma, [server, pdu, panel]);
      expect([counts.get(server), counts.get(pdu), counts.get(panel) ?? 0]).toEqual([2, 1, 0]);
      expect(await countConnectedPatchPortCables(prisma, panel)).toBe(0);
      expect((await zoneInventory(prisma, zoneId, orgId)).cables).toBe(2);
    });

    it('leaves the draw of a soft-deleted power cable out of the PDU utilization', async () => {
      const utilization = await loadPduPowerUtilization(prisma, pdu);
      expect(utilization.data[0]?.allocatedW).toBe(100);
    });

    it('owns only live cables', async () => {
      for (const supplierId of [null, orgId]) {
        const rows = await prisma.$queryRaw<Array<{ cableId: string }>>`
          SELECT "cableId" FROM (${ownedCableIds(supplierId)}) owned
          WHERE "cableId" IN (${Prisma.join([live, livePower, deadPatch, deadPower])})`;
        expect(rows.map((row) => row.cableId).sort()).toEqual([live, livePower].sort());
      }
    });

    it('frees a port held only by a soft-deleted cable for a new cable', async () => {
      const spare = await iface(await device('reader-spare'), 'eth9');
      await createCable([ifaceEnd(eth1), ifaceEnd(spare)]);
      expect(await liveCablesOn(ifaceEnd(eth1))).toBe(1);
    });
  });

  describe('decommission', () => {
    it("soft-deletes the device's cables with the device's deletedAt, so the far switch port takes a replacement", async () => {
      const server = await device('decom-server');
      const leaf = await device('decom-leaf');
      const eth0 = await iface(server, 'eth0');
      const swp1 = await iface(leaf, 'swp1');
      const original = await cable(ifaceEnd(eth0), ifaceEnd(swp1));

      await decommission(server);

      const [stamped, dead] = await Promise.all([
        prisma.cable.findUniqueOrThrow({ where: { id: original } }),
        prisma.device.findUniqueOrThrow({ where: { id: server } }),
      ]);
      expect(stamped.deletedAt).toEqual(dead.deletedAt);
      const replacement = await iface(await device('decom-replacement'), 'eth0');
      await createCable([ifaceEnd(replacement), ifaceEnd(swp1)]);
      expect(await liveCablesOn(ifaceEnd(swp1))).toBe(1);
    });
  });

  describe('concurrency', () => {
    it('turns a real lock timeout from Postgres into the caller-supplied retry conflict', async () => {
      const port = await iface(await device('timeout-leaf'), 'swp1');
      const peer = await iface(await device('timeout-peer'), 'eth0');
      const release = deferred();
      const locked = deferred();
      const holder = prisma.$transaction(
        async (tx) => {
          await lockCableEnds(tx, [ifaceEnd(port)]);
          locked.resolve();
          await release.promise;
        },
        { timeout: 15_000 },
      );
      await locked.promise;
      const impatient = {
        $transaction: <R>(run: (tx: Prisma.TransactionClient) => Promise<R>) =>
          prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '200ms'`;
            return run(tx);
          }),
      };

      const result = await settle(
        withCableEndLocks(impatient, [ifaceEnd(peer), ifaceEnd(port)], async () => null, retry),
      );
      release.resolve();
      await holder;

      expect(result).toEqual({ ok: false, error: new Error('retry') });
    });

    it('lets exactly one of two concurrent creates on a free port through', async () => {
      const port = await iface(await device('race-leaf'), 'swp1');
      const [a, b] = [await iface(await device('race-a'), 'eth0'), await iface(await device('race-b'), 'eth0')];
      const gate = deferred();
      const reached = deferred();

      const first = settle(
        createCable([ifaceEnd(a), ifaceEnd(port)], { hold: gate.promise, reached: reached.resolve }),
      );
      await reached.promise;
      const second = settle(createCable([ifaceEnd(b), ifaceEnd(port)]));
      await new Promise((resolve) => setTimeout(resolve, 200));
      gate.resolve();

      const results = await Promise.all([first, second]);
      expect(results.map((result) => result.ok)).toEqual([true, false]);
      expect(await liveCablesOn(ifaceEnd(port))).toBe(1);
    });

    it('soft-deletes a cable created while the far device was being decommissioned (create first)', async () => {
      const server = await device('create-first-server');
      const eth0 = await iface(server, 'eth0');
      const swp1 = await iface(await device('create-first-leaf'), 'swp1');
      const gate = deferred();
      const reached = deferred();
      let decommissioned = false;

      const create = settle(
        createCable([ifaceEnd(swp1), ifaceEnd(eth0)], { hold: gate.promise, reached: reached.resolve }),
      );
      await reached.promise;
      const decom = decommission(server).then(() => {
        decommissioned = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const blocked = !decommissioned;
      gate.resolve();
      await Promise.all([create, decom]);

      expect(blocked).toBe(true);
      expect(await liveCablesOn(ifaceEnd(eth0))).toBe(0);
    });

    it('refuses a create that waited on a decommission of its far device (decommission first)', async () => {
      const server = await device('decom-first-server');
      const eth0 = await iface(server, 'eth0');
      const swp1 = await iface(await device('decom-first-leaf'), 'swp1');
      const gate = deferred();
      const reached = deferred();

      const decom = decommission(server, { hold: gate.promise, reached: reached.resolve });
      await reached.promise;
      const create = settle(createCable([ifaceEnd(swp1), ifaceEnd(eth0)]));
      await new Promise((resolve) => setTimeout(resolve, 200));
      gate.resolve();
      await decom;

      const result = await create;
      expect(result.ok).toBe(false);
      expect(await prisma.cableTermination.count({ where: ifaceEnd(eth0) })).toBe(0);
    });
  });
});
