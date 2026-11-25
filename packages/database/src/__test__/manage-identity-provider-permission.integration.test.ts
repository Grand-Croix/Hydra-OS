import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';
import { rolledBack, type Tx } from './test-utils.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL(
    '../../prisma/migrations/20261118000000_add_manage_identity_provider_permission/migration.sql',
    import.meta.url,
  ),
  'utf8',
);
const STATEMENTS = MIGRATION_SQL.replace(/^--.*$/gm, '')
  .split(';')
  .map((statement) => statement.trim())
  .filter((statement) => statement.length > 0);

const MANAGE_IDENTITY_PROVIDER = { resource: 'organization', action: 'manage-identity-provider' };
const MANAGE_OWNERS = { resource: 'organization', action: 'manage-owners' };
const CONFIGURE_SSO = { resource: 'organization', action: 'configure-sso' };

async function runMigration(tx: Tx): Promise<void> {
  for (const statement of STATEMENTS) await tx.$executeRawUnsafe(statement);
}

describe('manage-identity-provider permission migration (static SQL)', () => {
  it('only inserts, and every insert is conflict-safe', () => {
    expect(STATEMENTS).toHaveLength(3);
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

describe.skipIf(!connectionString)('manage-identity-provider permission migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function ownerSystemRole(tx: Tx) {
    return tx.organizationMemberRole.findFirstOrThrow({
      where: { slug: 'owner', isSystem: true, organizationId: null, archivedAt: null },
    });
  }

  async function permissionIds(tx: Tx, roleId: string): Promise<string[]> {
    const rows = await tx.rolePermission.findMany({ where: { roleId }, select: { permissionId: true } });
    return rows.map((row) => row.permissionId).sort();
  }

  async function seedRolesFromBeforeTheMigration(tx: Tx) {
    await tx.rolePermission.deleteMany({ where: { permission: MANAGE_IDENTITY_PROVIDER } });
    const suffix = randomUUID();
    const organization = await tx.organization.create({
      data: { name: `identity-provider-grant-${suffix}`, tenantType: 'DemandCustomer' },
    });
    const owner = await ownerSystemRole(tx);
    const manageOwners = await tx.permission.upsert({
      where: { resource_action: MANAGE_OWNERS },
      update: {},
      create: MANAGE_OWNERS,
    });
    const configureSso = await tx.permission.upsert({
      where: { resource_action: CONFIGURE_SSO },
      update: {},
      create: CONFIGURE_SSO,
    });
    await tx.rolePermission.createMany({
      data: [{ roleId: owner.id, permissionId: manageOwners.id }],
      skipDuplicates: true,
    });
    const ownerPermissionIds = await permissionIds(tx, owner.id);
    const ownerClone = await tx.organizationMemberRole.create({
      data: {
        name: 'Owner clone',
        slug: `owner-clone-${suffix}`,
        organizationId: organization.id,
        rolePermissions: { create: ownerPermissionIds.map((permissionId) => ({ permissionId })) },
      },
    });
    const adminClone = await tx.organizationMemberRole.create({
      data: {
        name: 'Admin clone',
        slug: `admin-clone-${suffix}`,
        organizationId: organization.id,
        rolePermissions: { create: { permissionId: configureSso.id } },
      },
    });
    const archivedOwnerClone = await tx.organizationMemberRole.create({
      data: {
        name: 'Archived owner clone',
        slug: `archived-owner-clone-${suffix}`,
        organizationId: organization.id,
        archivedAt: new Date(),
        rolePermissions: { create: ownerPermissionIds.map((permissionId) => ({ permissionId })) },
      },
    });
    return { owner, ownerClone, adminClone, archivedOwnerClone };
  }

  async function holds(tx: Tx, roleId: string): Promise<boolean> {
    const match = await tx.rolePermission.findFirst({
      where: { roleId, permission: MANAGE_IDENTITY_PROVIDER },
      select: { id: true },
    });
    return match !== null;
  }

  async function holders(tx: Tx): Promise<string[]> {
    const rows = await tx.rolePermission.findMany({
      where: { permission: MANAGE_IDENTITY_PROVIDER },
      select: { id: true, roleId: true },
    });
    return rows.map((row) => `${row.roleId}:${row.id}`).sort();
  }

  it('holds the key on the owner system role once the migrations ran', async () => {
    await rolledBack(prisma, async (tx) => {
      expect(await holds(tx, (await ownerSystemRole(tx)).id)).toBe(true);
    });
  });

  it('grants the key to the owner system role and to an owner clone made before the migration', async () => {
    await rolledBack(prisma, async (tx) => {
      const { owner, ownerClone } = await seedRolesFromBeforeTheMigration(tx);
      expect(await holds(tx, owner.id)).toBe(false);
      expect(await holds(tx, ownerClone.id)).toBe(false);

      await runMigration(tx);

      expect(await holds(tx, owner.id)).toBe(true);
      expect(await holds(tx, ownerClone.id)).toBe(true);
      expect(await permissionIds(tx, ownerClone.id)).toEqual(await permissionIds(tx, owner.id));
    });
  });

  it('leaves an admin clone that holds configure-sso without the key', async () => {
    await rolledBack(prisma, async (tx) => {
      const { adminClone } = await seedRolesFromBeforeTheMigration(tx);

      await runMigration(tx);

      expect(await holds(tx, adminClone.id)).toBe(false);
    });
  });

  it('does not touch an archived owner clone', async () => {
    await rolledBack(prisma, async (tx) => {
      const { archivedOwnerClone } = await seedRolesFromBeforeTheMigration(tx);
      const before = await permissionIds(tx, archivedOwnerClone.id);

      await runMigration(tx);

      expect(await permissionIds(tx, archivedOwnerClone.id)).toEqual(before);
    });
  });

  it('grants the key to no role other than the owner system role and live roles that hold manage-owners', async () => {
    await rolledBack(prisma, async (tx) => {
      await seedRolesFromBeforeTheMigration(tx);

      await runMigration(tx);

      const granted = await tx.organizationMemberRole.findMany({
        where: { rolePermissions: { some: { permission: MANAGE_IDENTITY_PROVIDER } } },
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
      expect(granted.length).toBeGreaterThanOrEqual(2);
      expect(wider).toEqual([]);
    });
  });

  it('changes nothing on a second run', async () => {
    await rolledBack(prisma, async (tx) => {
      await seedRolesFromBeforeTheMigration(tx);
      await runMigration(tx);
      const once = await holders(tx);
      const permissions = await tx.permission.count();

      await runMigration(tx);

      expect(await holders(tx)).toEqual(once);
      expect(await tx.permission.count()).toBe(permissions);
    });
  });
});
