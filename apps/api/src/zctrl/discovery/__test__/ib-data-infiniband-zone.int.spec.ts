import { PrismaPg } from '@prisma/adapter-pg';
import { DeviceRole, InterfaceType, ZoneEastWestNetworkType, ZoneNetworkType } from '@repo/database';
import { randomUUID } from 'crypto';
import type { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMutations } from '../apply-mutations';
import type { CollectorContext } from '../collectors/collector.types';
import { IbDataHandler } from '../collectors/ib_data/ib_data.handler';

const logger = {
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  verbose: vi.fn(),
} as unknown as LoggerService;

const guidOf = (n: number) => `a088:c203:00e1:000${n}`;

const port = (n: number, overrides: Record<string, unknown> = {}) => ({
  mlx5_name: `mlx5_${n}`,
  guid: guidOf(n),
  link_type: 'InfiniBand',
  speed: '800 Gb/sec (4X XDR)',
  max_speed_gbps: 800,
  pci_device_id: '0x1023',
  port_state: '4: ACTIVE',
  link_oper_up: true,
  link_physical_up: true,
  ...overrides,
});

describe('ib_data in a VPC zone typed InfiniBand (integration, live DB)', () => {
  let prisma: PrismaClient;
  let orgId: string;
  let zoneId: string;
  let deviceId: string;
  let otherDeviceId: string;
  const handler = new IbDataHandler();

  const discover = async (rows: unknown[]) => {
    const device = await prisma.device.findUniqueOrThrow({ where: { id: deviceId }, include: { server: true } });
    const ctx: CollectorContext = {
      runId: randomUUID(),
      deviceId,
      device,
      rawBundle: {},
      logger,
      resolveInterfaceName: (name) => name,
      zoneEastWestNetworkType: ZoneEastWestNetworkType.INFINIBAND,
      zoneDefaultEgressType: null,
    };
    const mutation = await handler.handle(handler.schema.parse(rows), ctx);
    return applyMutations(prisma, deviceId, mutation, logger);
  };

  const rowsByName = async () =>
    Object.fromEntries(
      (await prisma.interface.findMany({ where: { deviceId, deletedAt: null } })).map((row) => [row.name, row]),
    );

  const seedTwoPorts = async () => {
    await prisma.interface.deleteMany({ where: { deviceId: { in: [deviceId, otherDeviceId] } } });
    await prisma.interface.createMany({
      data: Array.from({ length: 8 }, (_, i) => ({ deviceId, name: `eth${i + 1}`, type: InterfaceType.ETHERNET_800G })),
    });
    await discover([port(0), port(1)]);
    vi.mocked(logger.warn).mockClear();
  };

  beforeAll(async () => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is required for this integration test');
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

    orgId = (
      await prisma.organization.create({ data: { name: `it-ib-${randomUUID()}`, tenantType: 'SupplyCustomer' } })
    ).id;
    zoneId = (
      await prisma.zone.create({
        data: {
          name: `z-ib-${randomUUID().slice(0, 8)}`,
          organizationId: orgId,
          networkType: ZoneNetworkType.VPC,
          eastWestNetworkType: ZoneEastWestNetworkType.INFINIBAND,
        },
      })
    ).id;
    const createDevice = async () =>
      (
        await prisma.device.create({
          data: { name: `gpu-${randomUUID().slice(0, 8)}`, supplierId: orgId, role: DeviceRole.Server, zoneId },
        })
      ).id;
    deviceId = await createDevice();
    otherDeviceId = await createDevice();
    await prisma.server.create({ data: { deviceId } });
  }, 60_000);

  beforeEach(seedTwoPorts, 30_000);

  afterAll(async () => {
    await prisma.interface.deleteMany({ where: { deviceId: { in: [deviceId, otherDeviceId] } } });
    await prisma.server.deleteMany({ where: { deviceId } });
    await prisma.device.deleteMany({ where: { id: { in: [deviceId, otherDeviceId] } } });
    await prisma.zone.deleteMany({ where: { id: zoneId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  it('writes mlx5 rows with GUID and type, leaving the existing eth rows untouched', async () => {
    const rows = await rowsByName();
    expect(rows.mlx5_0).toMatchObject({
      guid: guidOf(0),
      linkType: 'INFINIBAND',
      type: InterfaceType.INFINIBAND_XDR,
      maxSpeedGbps: 800,
    });
    expect(rows.mlx5_1?.guid).toBe(guidOf(1));
    for (let i = 1; i <= 8; i++) {
      expect(rows[`eth${i}`]).toMatchObject({ type: InterfaceType.ETHERNET_800G, guid: null });
    }
    expect(Object.keys(rows)).toHaveLength(10);
  });

  it('keeps stored GUIDs when a later discovery cannot read them', async () => {
    await discover([port(0, { guid: null, pci_device_id: null }), port(1)]);

    expect((await rowsByName()).mlx5_0).toMatchObject({ guid: guidOf(0), pciDeviceId: '0x1023' });
  });

  it('writes link state through, so a dead port stops showing active', async () => {
    await discover([port(0, { port_state: '1: DOWN', link_oper_up: false, link_physical_up: false }), port(1)]);

    expect((await rowsByName()).mlx5_0).toMatchObject({
      portState: '1: DOWN',
      linkOperUp: false,
      linkPhysicalUp: false,
    });
  });

  it('never overwrites a type an operator set', async () => {
    await prisma.interface.updateMany({
      where: { deviceId, name: 'mlx5_1' },
      data: { type: InterfaceType.INFINIBAND_NDR },
    });

    await discover([port(0), port(1)]);

    expect((await rowsByName()).mlx5_1?.type).toBe(InterfaceType.INFINIBAND_NDR);
  });

  it('clears the InfiniBand type once a port reports an Ethernet link', async () => {
    await discover([port(0, { link_type: 'Ethernet' }), port(1)]);

    expect((await rowsByName()).mlx5_0).toMatchObject({ linkType: 'ETHERNET', type: null });
  });

  it('writes a changed GUID through, logs it and records a run issue', async () => {
    const result = await discover([port(0, { guid: 'b099:d304:00e2:0200' }), port(1)]);

    expect((await rowsByName()).mlx5_0?.guid).toBe('b099:d304:00e2:0200');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(`mlx5_0 on device ${deviceId}: guid changed ${guidOf(0)} -> b099:d304:00e2:0200`),
    );
    expect(result.issues).toEqual([expect.objectContaining({ code: 'GUID_CHANGED' })]);
  });

  it('follows the GUID when the driver renumbers the ports', async () => {
    const before = await rowsByName();
    await prisma.interface.update({ where: { id: before.mlx5_0!.id }, data: { description: 'leaf-1 port 1' } });

    const result = await discover([port(0, { guid: guidOf(1) }), port(1, { guid: guidOf(0) })]);

    const after = await rowsByName();
    expect(after.mlx5_1).toMatchObject({ id: before.mlx5_0!.id, guid: guidOf(0), description: 'leaf-1 port 1' });
    expect(after.mlx5_0).toMatchObject({ id: before.mlx5_1!.id, guid: guidOf(1) });
    expect(Object.keys(after)).toHaveLength(10);
    expect(result.issues).toEqual([]);
  });

  it('clears a GUID still recorded on another device and records the move', async () => {
    await prisma.interface.create({ data: { deviceId: otherDeviceId, name: 'mlx5_3', guid: guidOf(5) } });

    const result = await discover([port(0, { guid: guidOf(5) }), port(1)]);

    const stale = await prisma.interface.findFirst({ where: { deviceId: otherDeviceId, name: 'mlx5_3' } });
    expect(stale?.guid).toBeNull();
    expect((await rowsByName()).mlx5_0?.guid).toBe(guidOf(5));
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'GUID_MOVED', detail: expect.stringContaining('mlx5_3') }),
      ]),
    );
  });
});
