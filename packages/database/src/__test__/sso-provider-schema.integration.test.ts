import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const suffix = `sso-dx912-${Date.now()}`;

describe.skipIf(!connectionString)('SsoProvider schema', () => {
  let prisma: PrismaClient;
  let organizationId: string;

  beforeAll(async () => {
    prisma = createPrismaClient({ connectionString: connectionString! });
    const org = await prisma.organization.create({
      data: { name: `org-${suffix}`, tenantType: 'DemandCustomer' },
    });
    organizationId = org.id;
  });

  afterAll(async () => {
    await prisma.ssoProvider.deleteMany({ where: { domain: { contains: suffix } } });
    await prisma.user.deleteMany({ where: { email: { contains: suffix } } });
    await prisma.organization.deleteMany({ where: { name: { contains: suffix } } });
    await prisma.$disconnect();
  });

  it('applies enabled/required defaults on create', async () => {
    const row = await prisma.ssoProvider.create({
      data: {
        issuer: 'https://idp.example.test',
        domain: `a.${suffix}.test`,
        providerId: `prov-a-${suffix}`,
        organizationId,
      },
    });

    expect(row.enabled).toBe(true);
    expect(row.required).toBe(false);
    expect(row.oidcConfig).toBeNull();
    expect(row.samlConfig).toBeNull();
  });

  it('defaults exactDomain to false and defaultRoleId to null on create', async () => {
    const row = await prisma.ssoProvider.create({
      data: {
        issuer: 'https://idp.example.test',
        domain: `e.${suffix}.test`,
        providerId: `prov-e-${suffix}`,
        organizationId,
      },
    });

    expect(row.exactDomain).toBe(false);
    expect(row.defaultRoleId).toBeNull();
  });

  it('nulls defaultRoleId when the role row is deleted', async () => {
    const role = await prisma.organizationMemberRole.create({
      data: { name: `role-${suffix}`, slug: `role-${suffix}`, organizationId },
    });
    const row = await prisma.ssoProvider.create({
      data: {
        issuer: 'https://idp.example.test',
        domain: `f.${suffix}.test`,
        providerId: `prov-f-${suffix}`,
        organizationId,
        exactDomain: true,
        defaultRoleId: role.id,
      },
    });
    expect(row.defaultRoleId).toBe(role.id);

    await prisma.organizationMemberRole.delete({ where: { id: role.id } });

    const after = await prisma.ssoProvider.findUnique({ where: { id: row.id } });
    expect(after?.defaultRoleId).toBeNull();
    expect(after?.exactDomain).toBe(true);
  });

  it('defaults strict and demoteOnMissingClaim to false and breakGlassUserId to null on create', async () => {
    const row = await prisma.ssoProvider.create({
      data: {
        issuer: 'https://idp.example.test',
        domain: `g.${suffix}.test`,
        providerId: `prov-g-${suffix}`,
        organizationId,
      },
    });

    expect(row.strict).toBe(false);
    expect(row.demoteOnMissingClaim).toBe(false);
    expect(row.breakGlassUserId).toBeNull();
  });

  it('gives a provider that is deleted and created again a sessionsValidFrom of its own creation', async () => {
    const data = {
      issuer: 'https://idp.example.test',
      domain: `v.${suffix}.test`,
      providerId: `prov-v-${suffix}`,
      organizationId,
    };
    const first = await prisma.ssoProvider.create({ data });
    await prisma.ssoProvider.delete({ where: { id: first.id } });
    const recreated = await prisma.ssoProvider.create({ data });

    expect(first.sessionsValidFrom).toEqual(first.createdAt);
    expect(recreated.sessionsValidFrom).toEqual(recreated.createdAt);
    expect(recreated.sessionsValidFrom.getTime()).toBeGreaterThanOrEqual(first.sessionsValidFrom.getTime());
  });

  it('keeps breakGlassUserId when the user row is deleted', async () => {
    const user = await prisma.user.create({ data: { email: `break-glass@${suffix}.test` } });
    const row = await prisma.ssoProvider.create({
      data: {
        issuer: 'https://idp.example.test',
        domain: `h.${suffix}.test`,
        providerId: `prov-h-${suffix}`,
        organizationId,
        breakGlassUserId: user.id,
      },
    });

    await prisma.user.delete({ where: { id: user.id } });

    const after = await prisma.ssoProvider.findUnique({ where: { id: row.id } });
    expect(after?.breakGlassUserId).toBe(user.id);
  });

  it('lets unverified claims share a domain', async () => {
    const other = await prisma.ssoProvider.create({
      data: {
        issuer: 'https://other.example.test',
        domain: `a.${suffix}.test`,
        providerId: `prov-b-${suffix}`,
      },
    });

    expect(other.domainVerifiedAt).toBeNull();
  });

  it('rejects a second verified claim on the same domain but allows it once the first is displaced', async () => {
    const domain = `v.${suffix}.test`;
    const verifiedAt = new Date();
    await prisma.ssoProvider.create({
      data: {
        issuer: 'https://one.example.test',
        domain,
        providerId: `prov-v1-${suffix}`,
        domainVerifiedAt: verifiedAt,
      },
    });

    await expect(
      prisma.ssoProvider.create({
        data: {
          issuer: 'https://two.example.test',
          domain,
          providerId: `prov-v2-${suffix}`,
          domainVerifiedAt: verifiedAt,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    await prisma.ssoProvider.update({ where: { providerId: `prov-v1-${suffix}` }, data: { domainVerifiedAt: null } });
    await expect(
      prisma.ssoProvider.create({
        data: {
          issuer: 'https://two.example.test',
          domain,
          providerId: `prov-v2-${suffix}`,
          domainVerifiedAt: verifiedAt,
        },
      }),
    ).resolves.toMatchObject({ providerId: `prov-v2-${suffix}` });
  });

  it('rejects a duplicate providerId', async () => {
    await expect(
      prisma.ssoProvider.create({
        data: {
          issuer: 'https://other.example.test',
          domain: `b.${suffix}.test`,
          providerId: `prov-a-${suffix}`,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('deletes providers when the owning organization is deleted', async () => {
    const org = await prisma.organization.create({
      data: { name: `org-cascade-${suffix}`, tenantType: 'DemandCustomer' },
    });
    await prisma.ssoProvider.create({
      data: {
        issuer: 'https://idp.example.test',
        domain: `c.${suffix}.test`,
        providerId: `prov-c-${suffix}`,
        organizationId: org.id,
      },
    });

    await prisma.organization.delete({ where: { id: org.id } });

    const found = await prisma.ssoProvider.findUnique({
      where: { providerId: `prov-c-${suffix}` },
    });
    expect(found).toBeNull();
  });

  it('nulls userId when the registering user is deleted', async () => {
    const user = await prisma.user.create({ data: { email: `link@${suffix}.test` } });
    const row = await prisma.ssoProvider.create({
      data: {
        issuer: 'https://idp.example.test',
        domain: `d.${suffix}.test`,
        providerId: `prov-d-${suffix}`,
        userId: user.id,
        organizationId,
      },
    });

    await prisma.user.delete({ where: { id: user.id } });

    const after = await prisma.ssoProvider.findUnique({ where: { id: row.id } });
    expect(after?.userId).toBeNull();
    expect(after?.organizationId).toBe(organizationId);
  });
});
