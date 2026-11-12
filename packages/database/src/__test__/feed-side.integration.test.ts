import { feedSideFromText } from '@repo/utils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, outletFeedSideSql, powerPortFeedSideSql, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const LABELS = [
  'Feed A',
  'Power Inlet (Feed B)',
  'feed a (red)',
  'FEED B (blue)',
  'PSU feedA',
  'Feed C',
  'Feedback loop',
  'Feed Bank1',
  '',
];

describe.skipIf(!connectionString)('feed side SQL', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each(LABELS)('reads %j the same way as feedSideFromText', async (label) => {
    const rows = await prisma.$queryRaw<Array<{ side: string | null }>>`
      SELECT ${outletFeedSideSql('o')} AS side FROM (VALUES (${label}::text, NULL::text)) AS o("description", "powerPortId")
    `;
    expect(rows[0]?.side ?? null).toBe(feedSideFromText(label));
  });
});

describe.skipIf(!connectionString)('feed side SQL fallbacks', () => {
  let prisma: PrismaClient;
  const deviceIds: string[] = [];
  const cableIds: string[] = [];

  const newDevice = async (name: string) => {
    const device = await prisma.device.create({ data: { name: `${name}-${Date.now()}` } });
    deviceIds.push(device.id);
    return device;
  };

  const cable = async (powerPortId: string, powerOutletId: string, deletedAt: Date | null = null) => {
    const created = await prisma.cable.create({
      data: {
        deletedAt,
        terminations: {
          create: [
            { cableSide: 'A', terminationType: 'POWER_PORT', terminationId: powerPortId },
            { cableSide: 'B', terminationType: 'POWER_OUTLET', terminationId: powerOutletId },
          ],
        },
      },
    });
    cableIds.push(created.id);
  };

  const outletSide = async (id: string) => {
    const rows = await prisma.$queryRaw<Array<{ side: string | null }>>`
      SELECT ${outletFeedSideSql('o')} AS side FROM "PowerOutlet" o WHERE o.id = ${id}
    `;
    return rows[0]?.side ?? null;
  };

  const portSide = async (id: string) => {
    const rows = await prisma.$queryRaw<Array<{ side: string | null }>>`
      SELECT ${powerPortFeedSideSql('p')} AS side FROM "PowerPort" p WHERE p.id = ${id}
    `;
    return rows[0]?.side ?? null;
  };

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.cableTermination.deleteMany({ where: { cableId: { in: cableIds } } });
    await prisma.cable.deleteMany({ where: { id: { in: cableIds } } });
    await prisma.powerOutlet.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.powerPort.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.changelog.deleteMany({ where: { pk: { in: [...deviceIds, ...cableIds] } } });
    await prisma.$disconnect();
  });

  it('gives an unlabelled outlet the side of the inlet that feeds it', async () => {
    const pdu = await newDevice('feed-side-pdu-dual');
    await prisma.powerPort.create({ data: { deviceId: pdu.id, name: 'inlet-1', description: 'Feed A' } });
    const inlet = await prisma.powerPort.create({ data: { deviceId: pdu.id, name: 'inlet-2', description: 'Feed B' } });
    const outlet = await prisma.powerOutlet.create({
      data: { deviceId: pdu.id, name: 'outlet-1', powerPortId: inlet.id },
    });

    expect(await outletSide(outlet.id)).toBe('B');
  });

  it('leaves an unlabelled outlet without an inlet unset, even on a single-inlet PDU', async () => {
    const pdu = await newDevice('feed-side-pdu');
    await prisma.powerPort.create({ data: { deviceId: pdu.id, name: 'inlet', description: 'Feed B' } });
    const outlet = await prisma.powerOutlet.create({ data: { deviceId: pdu.id, name: 'outlet-1' } });

    expect(await outletSide(outlet.id)).toBeNull();
  });

  it('prefers the outlet label over its inlet', async () => {
    const pdu = await newDevice('feed-side-pdu-labelled');
    const inlet = await prisma.powerPort.create({ data: { deviceId: pdu.id, name: 'inlet', description: 'Feed B' } });
    const outlet = await prisma.powerOutlet.create({
      data: { deviceId: pdu.id, name: 'outlet-1', description: 'Feed A', powerPortId: inlet.id },
    });

    expect(await outletSide(outlet.id)).toBe('A');
  });

  it('gives an unlabelled power port the side of the outlet across its cable', async () => {
    const pdu = await newDevice('feed-side-pdu-cabled');
    const outlet = await prisma.powerOutlet.create({
      data: { deviceId: pdu.id, name: 'outlet-1', description: 'Feed A' },
    });
    const server = await newDevice('feed-side-server');
    const port = await prisma.powerPort.create({ data: { deviceId: server.id, name: 'PSU-1' } });
    await cable(port.id, outlet.id);

    expect(await portSide(port.id)).toBe('A');
  });

  it('prefers the power port label over the outlet across its cable', async () => {
    const pdu = await newDevice('feed-side-pdu-override');
    const outlet = await prisma.powerOutlet.create({
      data: { deviceId: pdu.id, name: 'outlet-1', description: 'Feed A' },
    });
    const server = await newDevice('feed-side-server-labelled');
    const port = await prisma.powerPort.create({
      data: { deviceId: server.id, name: 'PSU-1', description: 'Feed B' },
    });
    await cable(port.id, outlet.id);

    expect(await portSide(port.id)).toBe('B');
  });

  it('ignores the outlet across a soft-deleted cable', async () => {
    const pdu = await newDevice('feed-side-pdu-dead-cable');
    const outlet = await prisma.powerOutlet.create({
      data: { deviceId: pdu.id, name: 'outlet-1', description: 'Feed A' },
    });
    const server = await newDevice('feed-side-server-dead-cable');
    const port = await prisma.powerPort.create({ data: { deviceId: server.id, name: 'PSU-1' } });
    await cable(port.id, outlet.id, new Date());

    expect(await portSide(port.id)).toBeNull();
  });

  it('reads the outlet across the oldest live cable when a power port carries two', async () => {
    const pdu = await newDevice('feed-side-pdu-two-cables');
    const first = await prisma.powerOutlet.create({
      data: { deviceId: pdu.id, name: 'outlet-1', description: 'Feed B' },
    });
    const second = await prisma.powerOutlet.create({
      data: { deviceId: pdu.id, name: 'outlet-2', description: 'Feed A' },
    });
    const server = await newDevice('feed-side-server-two-cables');
    const port = await prisma.powerPort.create({ data: { deviceId: server.id, name: 'PSU-1' } });
    await cable(port.id, first.id);
    await cable(port.id, second.id);

    expect(await portSide(port.id)).toBe('B');
  });

  it('leaves an uncabled, unlabelled power port unset', async () => {
    const server = await newDevice('feed-side-server-loose');
    const port = await prisma.powerPort.create({ data: { deviceId: server.id, name: 'PSU-1' } });

    expect(await portSide(port.id)).toBeNull();
  });
});
