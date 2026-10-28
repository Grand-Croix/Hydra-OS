import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261001000000_bridge_heartbeat_intervals/migration.sql', import.meta.url),
  'utf8',
);

const BACKFILL_SQL = MIGRATION_SQL.split(';')
  .map((statement) => statement.trim())
  .find((statement) => statement.startsWith('UPDATE "BridgeHeartbeat"'));

describe.skipIf(!connectionString)('bridge heartbeat intervals migration (shipped SQL)', () => {
  let prisma: PrismaClient;
  const runId = randomUUID().slice(0, 8);
  let orgId: string;
  let zoneId: string;

  beforeAll(async () => {
    prisma = createPrismaClient({ connectionString: connectionString! });
    const org = await prisma.organization.create({
      data: { name: `heartbeat-intervals-${runId}`, tenantType: 'DemandCustomer' },
    });
    orgId = org.id;
    const zone = await prisma.zone.create({
      data: { name: `heartbeat-intervals-zone-${runId}`, organizationId: org.id },
    });
    zoneId = zone.id;
  });

  afterAll(async () => {
    await prisma.bridgeHeartbeat.deleteMany({ where: { zoneId } });
    await prisma.zone.deleteMany({ where: { id: zoneId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  it('replaces receivedAt with non-null millisecond firstSeenAt and lastSeenAt columns that default to now', async () => {
    const columns = await prisma.$queryRaw<
      Array<{ column_name: string; is_nullable: string; datetime_precision: number; column_default: string }>
    >`
      SELECT column_name, is_nullable, datetime_precision, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'BridgeHeartbeat'
        AND column_name IN ('receivedAt', 'firstSeenAt', 'lastSeenAt')
      ORDER BY column_name
    `;
    expect(columns).toEqual([
      { column_name: 'firstSeenAt', is_nullable: 'NO', datetime_precision: 3, column_default: 'CURRENT_TIMESTAMP' },
      { column_name: 'lastSeenAt', is_nullable: 'NO', datetime_precision: 3, column_default: 'CURRENT_TIMESTAMP' },
    ]);
  });

  it('renames the three heartbeat indexes onto lastSeenAt', async () => {
    const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'BridgeHeartbeat' AND indexname <> 'BridgeHeartbeat_pkey'
      ORDER BY indexname
    `;
    expect(indexes.map((index) => index.indexname)).toEqual([
      'BridgeHeartbeat_instanceId_lastSeenAt_idx',
      'BridgeHeartbeat_lastSeenAt_idx',
      'BridgeHeartbeat_zoneId_lastSeenAt_idx',
    ]);
  });

  it('backfills firstSeenAt from lastSeenAt so an existing row keeps its timestamp', async () => {
    const lastSeenAt = new Date('2026-09-30T10:01:00.000Z');
    const row = await prisma.bridgeHeartbeat.create({
      data: {
        zoneId,
        instanceId: `bridge-${runId}`,
        isLeader: true,
        netbirdIp: '100.64.0.1',
        brokkrWorkerVersion: '1.4.2',
        brokkrLiveVersion: '26.04',
        osImageVersion: 'img-1',
        firstSeenAt: new Date('2026-01-01T00:00:00.000Z'),
        lastSeenAt,
      },
    });
    expect(BACKFILL_SQL).toBeDefined();

    await prisma.$executeRawUnsafe(BACKFILL_SQL!);

    const after = await prisma.bridgeHeartbeat.findUniqueOrThrow({
      where: { id: row.id },
      select: { firstSeenAt: true, lastSeenAt: true },
    });
    expect(after).toEqual({ firstSeenAt: lastSeenAt, lastSeenAt });
  });

  it('gives a row inserted without either timestamp both values from the column defaults', async () => {
    const id = randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "BridgeHeartbeat"
        ("id", "zoneId", "instanceId", "isLeader", "netbirdIp", "brokkrWorkerVersion", "brokkrLiveVersion", "osImageVersion")
      VALUES (${id}, ${zoneId}, ${`bridge-default-${runId}`}, false, '', 'v', 'v', 'v')
    `;

    const row = await prisma.bridgeHeartbeat.findUniqueOrThrow({
      where: { id },
      select: { firstSeenAt: true, lastSeenAt: true },
    });
    expect(row.firstSeenAt).toBeInstanceOf(Date);
    expect(row.lastSeenAt).toBeInstanceOf(Date);
  });
});
