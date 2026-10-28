import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const actorUserId = 'schema-test-operator';

describe.skipIf(!connectionString)('AdminActivityLog schema', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.adminActivityLog.deleteMany({ where: { actorUserId } });
    await prisma.$disconnect();
  });

  it('persists an unscoped operator action with no organization', async () => {
    const row = await prisma.adminActivityLog.create({
      data: {
        actorUserId,
        actorEmail: 'operator@example.com',
        action: 'event-log.read',
        outcome: 'SUCCEEDED',
      },
    });

    expect(row.organizationId).toBeNull();
    expect(row.targetType).toBeNull();
    expect(row.internalDetail).toBeNull();
  });

  it('persists a refused action against the organization it named', async () => {
    const row = await prisma.adminActivityLog.create({
      data: {
        actorUserId,
        actorEmail: 'operator@example.com',
        organizationId: '00000000-0000-0000-0000-0000000000f1',
        action: 'event-log.read',
        targetType: 'event-log',
        targetId: '00000000-0000-0000-0000-0000000000f1',
        outcome: 'DENIED',
        requestId: 'req-schema-test',
        ipAddress: '203.0.113.9',
        userAgent: 'admin-spa/1.0',
        internalDetail: { query: { page: 1 } },
      },
    });

    expect(row.outcome).toBe('DENIED');
    expect(row.organizationId).toBe('00000000-0000-0000-0000-0000000000f1');
    expect(row.internalDetail).toEqual({ query: { page: 1 } });
  });

  it('accepts no organization foreign key so rows outlive the tenant they name', async () => {
    const rows = await prisma.$queryRaw<Array<{ constraint_name: string }>>`
      SELECT constraint_name FROM information_schema.table_constraints
      WHERE table_name = 'AdminActivityLog' AND constraint_type = 'FOREIGN KEY'
    `;

    expect(rows).toEqual([]);
  });

  it('defines the global newest-first feed index', async () => {
    const rows = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'AdminActivityLog'
    `;

    expect(rows.map((row) => row.indexname)).toContain('AdminActivityLog_createdAt_id_idx');
  });

  it('leads the projection index with organizationId so a tenant read is a filtered scan', async () => {
    const rows = await prisma.$queryRaw<Array<{ indexdef: string }>>`
      SELECT indexdef FROM pg_indexes
      WHERE tablename = 'AdminActivityLog' AND indexname = 'AdminActivityLog_organizationId_createdAt_id_idx'
    `;

    expect(rows[0]?.indexdef).toContain('("organizationId", "createdAt" DESC, id DESC)');
  });

  it('defines the per-actor and per-action indexes', async () => {
    const rows = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'AdminActivityLog'
    `;

    const names = rows.map((row) => row.indexname);
    expect(names).toContain('AdminActivityLog_actorUserId_createdAt_id_idx');
    expect(names).toContain('AdminActivityLog_action_createdAt_id_idx');
  });

  it('indexes targetId so a per-object audit lookup is not a sequential scan', async () => {
    const rows = await prisma.$queryRaw<Array<{ indexdef: string }>>`
      SELECT indexdef FROM pg_indexes
      WHERE tablename = 'AdminActivityLog' AND indexname = 'AdminActivityLog_targetId_createdAt_id_idx'
    `;

    expect(rows[0]?.indexdef).toContain('("targetId", "createdAt" DESC, id DESC)');
  });
});
