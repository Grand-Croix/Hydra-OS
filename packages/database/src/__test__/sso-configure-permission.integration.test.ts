import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const CONFIGURE_SSO = { resource: 'organization', action: 'configure-sso' };
const OWNER_MANAGEMENT = { resource: 'organization', action: 'manage-owners' };

describe.skipIf(!connectionString)('organization:configure-sso grant', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function systemRoleHolds(slug: string, permission: { resource: string; action: string }): Promise<boolean> {
    const match = await prisma.rolePermission.findFirst({
      where: {
        role: { slug, isSystem: true, organizationId: null, archivedAt: null },
        permission,
      },
      select: { id: true },
    });
    return match !== null;
  }

  it('grants configure-sso to the owner system role', async () => {
    expect(await systemRoleHolds('owner', CONFIGURE_SSO)).toBe(true);
  });

  it('grants configure-sso to the admin system role', async () => {
    expect(await systemRoleHolds('admin', CONFIGURE_SSO)).toBe(true);
  });

  it('withholds configure-sso from the member system role', async () => {
    expect(await systemRoleHolds('member', CONFIGURE_SSO)).toBe(false);
  });

  it('backfills every custom owner-capable role', async () => {
    const ownerCapableRoles = await prisma.organizationMemberRole.findMany({
      where: {
        organizationId: { not: null },
        isSystem: false,
        archivedAt: null,
        rolePermissions: { some: { permission: OWNER_MANAGEMENT } },
      },
      select: {
        slug: true,
        organizationId: true,
        rolePermissions: { where: { permission: CONFIGURE_SSO }, select: { id: true } },
      },
    });

    const missing = ownerCapableRoles
      .filter((role) => role.rolePermissions.length === 0)
      .map((role) => `${role.organizationId}/${role.slug}`);

    expect(missing).toEqual([]);
  });

  it('does not grant configure-sso to custom roles that lack manage-owners', async () => {
    const withoutOwnerManagement = await prisma.organizationMemberRole.findMany({
      where: {
        organizationId: { not: null },
        isSystem: false,
        archivedAt: null,
        rolePermissions: { none: { permission: OWNER_MANAGEMENT } },
      },
      select: {
        slug: true,
        organizationId: true,
        rolePermissions: { where: { permission: CONFIGURE_SSO }, select: { id: true } },
      },
    });

    const unexpected = withoutOwnerManagement
      .filter((role) => role.rolePermissions.length > 0)
      .map((role) => `${role.organizationId}/${role.slug}`);

    expect(unexpected).toEqual([]);
  });
});
