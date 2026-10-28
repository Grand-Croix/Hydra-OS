import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261003000200_copy_discovery_tags_to_live_os/migration.sql', import.meta.url),
  'utf8',
);

describe.skipIf(!connectionString)('copy discovery tags migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const counts = async () => ({
    servers: await prisma.server.count({ where: { liveLayerId: { not: null } } }),
    zones: await prisma.zone.count({ where: { liveLayerId: { not: null } } }),
  });

  it('changes nothing on a second run', async () => {
    await prisma.$executeRawUnsafe(MIGRATION_SQL);
    const first = await counts();

    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(await counts()).toEqual(first);
  });
});
