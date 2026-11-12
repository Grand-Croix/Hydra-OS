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
