import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { seedSsoProviders } from '../seed-sso-provider';

const SSO_ORG_ID = '00000000-0000-0000-0000-000000000003';
const SSO_REQUIRED_ORG_ID = '00000000-0000-0000-0000-000000000004';

function makeApp(options?: { inviteeExists?: boolean; pendingInvitation?: { id: string; expiresAt: Date } }) {
  const users = new Map([['sso-owner@brokkr.local', { id: 'user-sso-owner' }]]);
  if (options?.inviteeExists) {
    users.set('sso-invitee@sso.brokkr.local', { id: 'user-invitee' });
  }
  const prisma = {
    ssoProvider: { upsert: vi.fn().mockResolvedValue({}) },
    organizationMemberRole: { findMany: vi.fn().mockResolvedValue([{ id: 'role-member' }]) },
    user: {
      findUnique: vi.fn(({ where }: { where: { email: string } }) => Promise.resolve(users.get(where.email) ?? null)),
    },
    invitation: {
      findFirst: vi.fn().mockResolvedValue(options?.pendingInvitation ?? null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
  };
  const get = vi.fn(() => prisma);
  return { app: { get } as never, get, prisma };
}

function expectedOidcConfig(issuer: string, clientId: string, clientSecret: string) {
  return {
    issuer,
    clientId,
    clientSecret,
    authorizationEndpoint: `${issuer}/auth`,
    tokenEndpoint: `${issuer}/token`,
    tokenEndpointAuthentication: 'client_secret_basic',
    jwksEndpoint: `${issuer}/keys`,
    discoveryEndpoint: `${issuer}/.well-known/openid-configuration`,
    userInfoEndpoint: `${issuer}/userinfo`,
    overrideUserInfo: false,
    scopes: ['openid', 'email', 'profile'],
  };
}

describe('seedSsoProviders', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('HH_ENV', 'dev');
    vi.stubEnv('AUTH_BYPASS_ENABLED', 'true');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does nothing when the local auth-bypass policy is disabled', async () => {
    vi.stubEnv('AUTH_BYPASS_ENABLED', '');
    const { app, get } = makeApp();
    await seedSsoProviders(app);
    expect(get).not.toHaveBeenCalled();
  });

  it('upserts both dex providers with the stored oidc config shape', async () => {
    const { app, prisma } = makeApp();
    await seedSsoProviders(app);

    expect(prisma.ssoProvider.upsert).toHaveBeenCalledTimes(2);
    const [first, second] = prisma.ssoProvider.upsert.mock.calls.map(([call]) => call);

    expect(first.where).toEqual({ providerId: `org-${SSO_ORG_ID}` });
    expect(first.create).toMatchObject({
      providerId: `org-${SSO_ORG_ID}`,
      issuer: 'http://127.0.0.1:5556/dex',
      domain: 'sso.brokkr.local',
      organizationId: SSO_ORG_ID,
      enabled: true,
      required: false,
      domainVerifiedAt: expect.any(Date),
      domainVerificationToken: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(JSON.parse(first.create.oidcConfig)).toEqual(
      expectedOidcConfig('http://127.0.0.1:5556/dex', 'brokkr-local', 'brokkr-local-secret'),
    );
    expect(first.update).toEqual({
      issuer: 'http://127.0.0.1:5556/dex',
      domain: 'sso.brokkr.local',
      oidcConfig: first.create.oidcConfig,
      organizationId: SSO_ORG_ID,
      enabled: true,
      required: false,
      domainVerifiedAt: expect.any(Date),
    });

    expect(second.where).toEqual({ providerId: `org-${SSO_REQUIRED_ORG_ID}` });
    expect(second.create).toMatchObject({
      providerId: `org-${SSO_REQUIRED_ORG_ID}`,
      domain: 'sso-required.brokkr.local',
      organizationId: SSO_REQUIRED_ORG_ID,
      enabled: true,
      required: true,
    });
    expect(second.update).toMatchObject({ required: true });
  });

  it('honors the LOCAL_SSO env overrides', async () => {
    vi.stubEnv('LOCAL_SSO_ISSUER', 'http://dex.internal:6006/dex');
    vi.stubEnv('LOCAL_SSO_CLIENT_ID', 'other-client');
    vi.stubEnv('LOCAL_SSO_CLIENT_SECRET', 'other-secret');
    const { app, prisma } = makeApp();
    await seedSsoProviders(app);

    const [first] = prisma.ssoProvider.upsert.mock.calls.map(([call]) => call);
    expect(first.create.issuer).toBe('http://dex.internal:6006/dex');
    expect(JSON.parse(first.create.oidcConfig)).toEqual(
      expectedOidcConfig('http://dex.internal:6006/dex', 'other-client', 'other-secret'),
    );
  });

  it('creates the pending invitation for the sso invitee when absent', async () => {
    const { app, prisma } = makeApp();
    await seedSsoProviders(app);

    expect(prisma.invitation.create).toHaveBeenCalledWith({
      data: {
        email: 'sso-invitee@sso.brokkr.local',
        organizationId: SSO_ORG_ID,
        assignedRoleId: 'role-member',
        status: 'pending',
        inviterId: 'user-sso-owner',
        expiresAt: new Date('2026-01-03T00:00:00.000Z'),
      },
    });
    expect(prisma.invitation.update).not.toHaveBeenCalled();
  });

  it('skips the invitation when the invitee user already exists', async () => {
    const { app, prisma } = makeApp({ inviteeExists: true });
    await seedSsoProviders(app);

    expect(prisma.invitation.findFirst).not.toHaveBeenCalled();
    expect(prisma.invitation.create).not.toHaveBeenCalled();
    expect(prisma.invitation.update).not.toHaveBeenCalled();
  });

  it('refreshes an expired pending invitation', async () => {
    const { app, prisma } = makeApp({
      pendingInvitation: { id: 'inv-1', expiresAt: new Date('2025-12-31T00:00:00.000Z') },
    });
    await seedSsoProviders(app);

    expect(prisma.invitation.create).not.toHaveBeenCalled();
    expect(prisma.invitation.update).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { expiresAt: new Date('2026-01-03T00:00:00.000Z') },
    });
  });

  it('leaves an unexpired pending invitation untouched', async () => {
    const { app, prisma } = makeApp({
      pendingInvitation: { id: 'inv-1', expiresAt: new Date('2026-01-02T00:00:00.000Z') },
    });
    await seedSsoProviders(app);

    expect(prisma.invitation.create).not.toHaveBeenCalled();
    expect(prisma.invitation.update).not.toHaveBeenCalled();
  });
});
