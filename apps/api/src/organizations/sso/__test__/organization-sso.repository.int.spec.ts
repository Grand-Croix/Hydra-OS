// Proves on Postgres that a guarded provider write lands on an unchanged row and on no other.
// Needs DATABASE_URL on a migrated database; each test works on its own provider row.
import { createPrismaClient, type PrismaClient, type SsoProvider } from '@repo/database';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OrganizationSsoRepository } from '../organization-sso.repository';

const skip = !process.env.DATABASE_URL;
const RUN = `sso-guarded-write-${randomUUID().slice(0, 8)}`;
const OWNER_ISSUER = 'https://idp.example.test';
const CALLER_ISSUER = 'https://caller-idp.example.test';

let prisma: PrismaClient;
let repository: OrganizationSsoRepository;
let organizationId: string;
let roleId: string;
let userId: string;

beforeAll(async () => {
  if (skip) return;
  prisma = createPrismaClient({ connectionString: process.env.DATABASE_URL! });
  await prisma.$connect();
  repository = new OrganizationSsoRepository(prisma as never);
  organizationId = (await prisma.organization.create({ data: { name: RUN, tenantType: 'DemandCustomer' } })).id;
  roleId = (
    await prisma.organizationMemberRole.create({ data: { name: RUN, slug: RUN, organizationId } })
  ).id;
  userId = (await prisma.user.create({ data: { email: `${RUN}@example.test` } })).id;
}, 60_000);

afterAll(async () => {
  if (skip) return;
  await prisma.ssoProvider.deleteMany({ where: { providerId: { startsWith: RUN } } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.organization.deleteMany({ where: { id: organizationId } });
  await prisma.$disconnect();
}, 60_000);

const createProvider = (providerId: string, overrides: Partial<SsoProvider> = {}) =>
  prisma.ssoProvider.create({
    data: {
      providerId,
      issuer: OWNER_ISSUER,
      domain: `${providerId}.example.test`,
      oidcConfig: JSON.stringify({ issuer: OWNER_ISSUER, clientId: 'client-1', clientSecret: 'secret-1' }),
      organizationId,
      defaultRoleId: roleId,
      ...overrides,
    },
  });

describe.skipIf(skip)('guarded provider writes on Postgres', () => {
  it('lands on the row that the request read and returns it', async () => {
    const read = await createProvider(`${RUN}-unchanged`);

    const written = await repository.updateIfUnchanged(read, { enabled: false, exactDomain: true });

    expect(written).toMatchObject({ id: read.id, enabled: false, exactDomain: true, defaultRoleId: roleId });
  });

  it('lands on a row with no roles claim, no default role and no client configuration', async () => {
    const read = await createProvider(`${RUN}-nulls`, { oidcConfig: null, defaultRoleId: null });

    await expect(repository.updateIfUnchanged(read, { enabled: false })).resolves.toMatchObject({ enabled: false });
  });

  it('still lands after a sign-in recorded a role sync on the row', async () => {
    const read = await createProvider(`${RUN}-signed-in`);
    await repository.recordRoleSyncDiagnostic(read.providerId, {
      claimValue: 'Admin',
      resolvedRoleId: roleId,
      verifiedAt: new Date(),
    });

    await expect(repository.updateIfUnchanged(read, { enabled: false })).resolves.toMatchObject({ enabled: false });
  });

  it.each([
    ['sign-in switch', { enabled: false }],
    ['required switch', { required: true }],
    ['issuer', { issuer: CALLER_ISSUER }],
    ['client configuration', { oidcConfig: JSON.stringify({ issuer: OWNER_ISSUER, clientId: 'client-2' }) }],
    ['domain', { domain: `${RUN}-moved.example.test` }],
    ['domain match mode', { exactDomain: true }],
    ['session validity bound', { sessionsValidFrom: new Date('2030-01-01') }],
    ['roles claim', { rolesClaimName: 'groups' }],
    ['default role', { defaultRoleId: null }],
  ])('writes nothing after another save changed the %s', async (label, change) => {
    const read = await createProvider(`${RUN}-${label.replaceAll(' ', '-')}`);
    await prisma.ssoProvider.update({ where: { id: read.id }, data: change });

    await expect(repository.updateIfUnchanged(read, { defaultRoleId: roleId, enabled: false })).resolves.toBeNull();
    await expect(prisma.ssoProvider.findUnique({ where: { id: read.id } })).resolves.toMatchObject({
      enabled: true,
      ...change,
    });
  });

  it('writes nothing and keeps the linked accounts after the provider was deleted and created again', async () => {
    const providerId = `${RUN}-recreated`;
    const read = await createProvider(providerId);
    await prisma.ssoProvider.delete({ where: { id: read.id } });
    const recreated = await createProvider(providerId, { issuer: CALLER_ISSUER, defaultRoleId: null });
    const account = await prisma.account.create({ data: { userId, providerId } });

    await expect(repository.updateIfUnchanged(read, { defaultRoleId: roleId })).resolves.toBeNull();
    await expect(
      repository.updateAndUnlinkAccountsIfUnchanged(read, { issuer: OWNER_ISSUER, defaultRoleId: roleId }),
    ).resolves.toBeNull();

    await expect(prisma.ssoProvider.findUnique({ where: { providerId } })).resolves.toMatchObject({
      id: recreated.id,
      issuer: CALLER_ISSUER,
      defaultRoleId: null,
    });
    await expect(prisma.account.findUnique({ where: { id: account.id } })).resolves.not.toBeNull();
  });

  it('unlinks the accounts in the same write when the row is unchanged', async () => {
    const providerId = `${RUN}-unlinked`;
    const read = await createProvider(providerId);
    const account = await prisma.account.create({ data: { userId, providerId } });

    await expect(
      repository.updateAndUnlinkAccountsIfUnchanged(read, { issuer: CALLER_ISSUER }),
    ).resolves.toMatchObject({ id: read.id, issuer: CALLER_ISSUER });
    await expect(prisma.account.findUnique({ where: { id: account.id } })).resolves.toBeNull();
  });

  it('lets one of two saves that read the same row land', async () => {
    const read = await createProvider(`${RUN}-two-saves`);

    const outcomes = await Promise.all([
      repository.updateAndUnlinkAccountsIfUnchanged(read, { issuer: CALLER_ISSUER, defaultRoleId: null }),
      repository.updateIfUnchanged(read, { defaultRoleId: roleId, enabled: false }),
    ]);

    expect(outcomes.filter((row) => row !== null)).toHaveLength(1);
    const stored = await prisma.ssoProvider.findUnique({ where: { id: read.id } });
    expect([stored?.issuer, stored?.defaultRoleId]).not.toEqual([CALLER_ISSUER, roleId]);
  });

  it('scopes a registered row once and refuses a row that a save already scoped', async () => {
    const registered = await createProvider(`${RUN}-registered`, { organizationId: null, defaultRoleId: null });

    await expect(
      repository.scopeRegistered(registered.id, { organizationId, defaultRoleId: roleId }),
    ).resolves.toMatchObject({ organizationId, defaultRoleId: roleId });
    await expect(repository.scopeRegistered(registered.id, { organizationId, defaultRoleId: null })).resolves.toBeNull();
    await expect(prisma.ssoProvider.findUnique({ where: { id: registered.id } })).resolves.toMatchObject({
      defaultRoleId: roleId,
    });
  });
});
