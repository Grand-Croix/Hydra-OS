import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261003000000_live_os_layers/migration.sql', import.meta.url),
  'utf8',
);

describe.skipIf(!connectionString)('live os layers migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('leaves both live OS rows as LIVE layers in the liveOS group', async () => {
    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    const rows = await prisma.layer.findMany({
      where: { slug: { in: ['brokkr-live', 'brokkr-live-light'] } },
      select: { slug: true, kind: true, layerGroup: { select: { slug: true } } },
      orderBy: { slug: 'asc' },
    });
    expect(rows).toEqual([
      { slug: 'brokkr-live', kind: 'LIVE', layerGroup: { slug: 'liveOS' } },
      { slug: 'brokkr-live-light', kind: 'LIVE', layerGroup: { slug: 'liveOS' } },
    ]);
  });

  it('turns a COMPONENT row from an older seed into LIVE and keeps its name', async () => {
    const before = await prisma.layer.findUniqueOrThrow({ where: { slug: 'brokkr-live' }, select: { name: true } });
    await prisma.layer.update({ where: { slug: 'brokkr-live' }, data: { kind: 'COMPONENT' } });

    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(
      await prisma.layer.findUniqueOrThrow({ where: { slug: 'brokkr-live' }, select: { kind: true, name: true } }),
    ).toEqual({ kind: 'LIVE', name: before.name });
  });

  it('does not rename the liveOS group', async () => {
    const select = { name: true, selectionType: true } as const;
    const before = await prisma.layerGroup.findUniqueOrThrow({ where: { slug: 'liveOS' }, select });

    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(await prisma.layerGroup.findUniqueOrThrow({ where: { slug: 'liveOS' }, select })).toEqual(before);
  });

  it('moves deployments off the ubuntu rescue os onto `brokkr-live`', async () => {
    const suffix = `${Date.now()}`;
    const group = await prisma.layerGroup.findUniqueOrThrow({ where: { slug: 'liveOS' }, select: { id: true } });
    const legacyBefore = await prisma.layer.findUnique({ where: { slug: 'ubuntu-rescue-os' }, select: { id: true } });
    const legacy =
      legacyBefore ??
      (await prisma.layer.create({
        data: { slug: 'ubuntu-rescue-os', name: 'Ubuntu Rescue OS', layerGroupId: group.id },
        select: { id: true },
      }));
    const organization = await prisma.organization.create({
      data: { name: `live-os-rescue-${suffix}`, tenantType: 'DemandCustomer' },
    });
    const user = await prisma.user.create({ data: { email: `live-os-rescue-${suffix}@example.test` } });
    const device = await prisma.device.create({ data: { name: `live-os-rescue-${suffix}` } });
    const server = await prisma.server.create({ data: { deviceId: device.id } });
    const deployment = await prisma.deployment.create({
      data: {
        startDate: new Date(),
        type: 'SELF_SERVICE',
        serverId: server.id,
        deployerId: user.id,
        customerId: organization.id,
        rescueLayerId: legacy.id,
      },
    });

    try {
      await prisma.$executeRawUnsafe(MIGRATION_SQL);

      const live = await prisma.layer.findUniqueOrThrow({ where: { slug: 'brokkr-live' }, select: { id: true } });
      expect(
        await prisma.deployment.findUniqueOrThrow({ where: { id: deployment.id }, select: { rescueLayerId: true } }),
      ).toEqual({ rescueLayerId: live.id });
    } finally {
      await prisma.deployment.deleteMany({ where: { id: deployment.id } });
      await prisma.server.deleteMany({ where: { id: server.id } });
      await prisma.device.deleteMany({ where: { id: device.id } });
      await prisma.user.deleteMany({ where: { id: user.id } });
      await prisma.organization.deleteMany({ where: { id: organization.id } });
      await prisma.changelog.deleteMany({
        where: { pk: { in: [deployment.id, server.id, device.id, user.id, organization.id] } },
      });
      if (legacyBefore === null) await prisma.layer.deleteMany({ where: { slug: 'ubuntu-rescue-os' } });
    }
  });
});
