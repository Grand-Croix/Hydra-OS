import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';
import { rolledBack, type Tx } from './test-utils.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261113100000_grant_service_user_permissions/migration.sql', import.meta.url),
  'utf8',
);
const STATEMENTS = MIGRATION_SQL.split(';')
  .map((statement) => statement.trim())
  .filter((statement) => statement.length > 0);

const SERVICE_USER = { resource: 'service-user' };
const MANAGE_OWNERS = { resource: 'organization', action: 'manage-owners' };

async function runMigration(tx: Tx): Promise<void> {
  for (const statement of STATEMENTS) await tx.$executeRawUnsafe(statement);
}

describe('service-user permission grant migration (static SQL)', () => {
  it('only inserts, and every insert is conflict-safe', () => {
    expect(STATEMENTS.length).toBeGreaterThan(0);
    for (const statement of STATEMENTS) {
      expect(statement).toMatch(/^INSERT INTO/);
      expect(statement).toMatch(/ON CONFLICT .* DO NOTHING$/s);
    }
    expect(MIGRATION_SQL).not.toMatch(/\b(DELETE|UPDATE|DROP|TRUNCATE)\b/i);
  });

  it('names the owner system role and no other system role', () => {
    expect(MIGRATION_SQL).toMatch(/r\."slug" = 'owner'/);
    expect(MIGRATION_SQL).not.toMatch(/'(admin|operator|member|reader|billing)'/);
  });

  it('limits custom roles to those that hold organization:manage-owners', () => {
    expect(MIGRATION_SQL).toMatch(/mo\."resource" = 'organization' AND mo\."action" = 'manage-owners'/);
  });
});

describe.skipIf(!connectionString)('service-user permission grant migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedCustomRoles(tx: Tx) {
    const suffix = randomUUID();
    const organization = await tx.organization.create({
      data: { name: `service-user-grant-${suffix}`, tenantType: 'DemandCustomer' },
    });
    const manageOwners = await tx.permission.upsert({
      where: { resource_action: MANAGE_OWNERS },
      update: {},
      create: MANAGE_OWNERS,
    });
    const ownerCapable = await tx.organizationMemberRole.create({
      data: {
        name: 'Owner clone',
        slug: `owner-clone-${suffix}`,
        organizationId: organization.id,
        rolePermissions: { create: { permissionId: manageOwners.id } },
      },
    });
    const withoutOwnerManagement = await tx.organizationMemberRole.create({
      data: { name: 'Admin clone', slug: `admin-clone-${suffix}`, organizationId: organization.id },
    });
    const archived = await tx.organizationMemberRole.create({
      data: {
        name: 'Archived owner clone',
        slug: `archived-owner-clone-${suffix}`,
        organizationId: organization.id,
        archivedAt: new Date(),
        rolePermissions: { create: { permissionId: manageOwners.id } },
      },
    });
    return { ownerCapable, withoutOwnerManagement, archived };
  }

  async function serviceUserActions(tx: Tx, roleId: string): Promise<string[]> {
    const rows = await tx.rolePermission.findMany({
      where: { roleId, permission: SERVICE_USER },
      select: { permission: { select: { action: true } } },
    });
    return rows.map((row) => row.permission.action).sort();
  }

  async function holders(tx: Tx): Promise<string[]> {
    const rows = await tx.rolePermission.findMany({
      where: { permission: SERVICE_USER },
      select: { roleId: true, permission: { select: { action: true } } },
    });
    return rows.map((row) => `${row.roleId}:${row.permission.action}`).sort();
  }

  it('grants both keys to the owner system role and owner-capable custom roles, and to no other role', async () => {
    await rolledBack(prisma, async (tx) => {
      await tx.rolePermission.deleteMany({ where: { permission: SERVICE_USER } });
      const { ownerCapable, withoutOwnerManagement, archived } = await seedCustomRoles(tx);
      const ownerSystemRole = await tx.organizationMemberRole.findFirstOrThrow({
        where: { slug: 'owner', isSystem: true, organizationId: null, archivedAt: null },
      });

      await runMigration(tx);

      expect(await serviceUserActions(tx, ownerSystemRole.id)).toEqual(['manage', 'read']);
      expect(await serviceUserActions(tx, ownerCapable.id)).toEqual(['manage', 'read']);
      expect(await serviceUserActions(tx, withoutOwnerManagement.id)).toEqual([]);
      expect(await serviceUserActions(tx, archived.id)).toEqual([]);

      const granted = await tx.organizationMemberRole.findMany({
        where: { rolePermissions: { some: { permission: SERVICE_USER } } },
        select: {
          slug: true,
          isSystem: true,
          organizationId: true,
          archivedAt: true,
          rolePermissions: { where: { permission: MANAGE_OWNERS }, select: { id: true } },
        },
      });
      const wider = granted.filter((role) =>
        role.isSystem
          ? role.slug !== 'owner' || role.organizationId !== null
          : role.archivedAt !== null || role.rolePermissions.length === 0,
      );
      expect(wider).toEqual([]);
    });
  });

  it('is idempotent when run twice', async () => {
    await rolledBack(prisma, async (tx) => {
      await seedCustomRoles(tx);
      await runMigration(tx);
      const once = await holders(tx);

      await runMigration(tx);

      expect(await holders(tx)).toEqual(once);
    });
  });
});
