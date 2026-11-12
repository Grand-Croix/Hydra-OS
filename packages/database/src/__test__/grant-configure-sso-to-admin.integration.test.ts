// Proves the shipped configure-sso admin grant migration: grants only the admin system role, and is idempotent.
// DB cases run inside a rolled-back transaction and skip without DATABASE_URL.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';
import { rolledBack, type Tx } from './test-utils.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261110100000_grant_configure_sso_to_admin/migration.sql', import.meta.url),
  'utf8',
);
const STATEMENTS = MIGRATION_SQL.split(';')
  .map((statement) => statement.trim())
  .filter((statement) => statement.length > 0);

const CONFIGURE_SSO = { resource: 'organization', action: 'configure-sso' };

async function runMigration(tx: Tx): Promise<void> {
  for (const statement of STATEMENTS) await tx.$executeRawUnsafe(statement);
}

describe('configure-sso admin grant migration (static SQL)', () => {
  it('only inserts, and every insert is conflict-safe', () => {
    expect(STATEMENTS.length).toBeGreaterThan(0);
    for (const statement of STATEMENTS) {
      expect(statement).toMatch(/^INSERT INTO/);
      expect(statement).toMatch(/ON CONFLICT/);
    }
    expect(MIGRATION_SQL).not.toMatch(/\b(DELETE|UPDATE|DROP|TRUNCATE)\b/i);
  });

  it('targets the admin system role by slug', () => {
    expect(MIGRATION_SQL).toMatch(/r\."slug" = 'admin'/);
    expect(MIGRATION_SQL).toMatch(/r\."isSystem" = true AND r\."organizationId" IS NULL/);
  });
});

describe.skipIf(!connectionString)('configure-sso admin grant migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function holders(tx: Tx): Promise<string[]> {
    const rows = await tx.rolePermission.findMany({
      where: { permission: CONFIGURE_SSO },
      select: { role: { select: { slug: true, isSystem: true, organizationId: true } } },
    });
    return rows.map((row) => `${row.role.isSystem ? 'system' : 'custom'}:${row.role.slug}`).sort();
  }

  it('grants the admin system role from a state that lacks the grant, and touches no other role', async () => {
    await rolledBack(prisma, async (tx) => {
      await tx.rolePermission.deleteMany({
        where: { permission: CONFIGURE_SSO, role: { slug: 'admin', isSystem: true, organizationId: null } },
      });
      const before = await holders(tx);
      expect(before).not.toContain('system:admin');

      await runMigration(tx);

      const after = await holders(tx);
      expect(after).toContain('system:admin');
      expect(after.filter((holder) => holder !== 'system:admin')).toEqual(before);
      expect(after).not.toContain('system:member');
    });
  });

  it('is idempotent when run twice', async () => {
    await rolledBack(prisma, async (tx) => {
      await runMigration(tx);
      const once = await holders(tx);

      await runMigration(tx);

      expect(await holders(tx)).toEqual(once);
    });
  });
});
