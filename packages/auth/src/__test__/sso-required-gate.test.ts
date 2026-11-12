import type { SsoProvider } from '@repo/database';
import { createPrismaClient } from '@repo/database';
import { rejectSsoRequiredPasswordAuth, rejectSsoRequiredPasswordReset } from '@repo/sso';
import { APIError } from 'better-auth/api';
import { describe, expect, it, vi } from 'vitest';
import { createAuthClient, isMainAppOwnerCapableRole } from '../index';
import { MAIN_APP_PERMISSIONS } from '../rbac/main-app-permissions';
import {
  buildDatabase,
  ORIGIN as FAKE_ORIGIN,
  providerRow as fakeProviderRow,
  type Row,
  type Tables,
} from './sso-fake-database';

const SSO_REQUIRED_MESSAGE = 'Your organization requires SSO sign-in. Use Sign in with SSO.';

const providerFixture = (overrides: Partial<SsoProvider> = {}): SsoProvider => ({
  id: 'sso-1',
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  oidcConfig: null,
  samlConfig: null,
  providerId: 'org-1',
  userId: null,
  organizationId: 'org-1',
  enabled: true,
  required: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const ownerRolePermissions = MAIN_APP_PERMISSIONS.map(({ resource, action }) => ({
  permission: { resource, action },
}));

const memberRolePermissions = [{ permission: { resource: 'device', action: 'read' } }];

const memberFixture = (
  rolePermissions: { permission: { resource: string; action: string } }[],
  organizationId = 'org-1',
  deletedAt: Date | null = null,
) => ({
  organizationId,
  deletedAt,
  assignedRole: { rolePermissions },
});

const buildPrisma = ({
  providers = [],
  user = null,
  members = [],
}: {
  providers?: SsoProvider[];
  user?: { id: string; email?: string } | null;
  members?: ReturnType<typeof memberFixture>[];
} = {}) => {
  const prismaClient = createPrismaClient({ connectionString: 'postgresql://test:test@127.0.0.1:5432/test' });
  const findMany = vi
    .fn()
    .mockResolvedValue(
      providers.filter((provider) => provider.required && provider.enabled && provider.organizationId !== null),
    );
  const userFindUnique = vi.fn().mockImplementation(({ where }) => {
    if (!user) return Promise.resolve(null);
    if ('id' in where) return Promise.resolve(where.id === user.id ? { email: user.email } : null);
    return Promise.resolve(user);
  });
  const memberFindMany = vi
    .fn()
    .mockImplementation(({ where }) =>
      Promise.resolve(
        members
          .filter((member) => where.organizationId.in.includes(member.organizationId) && member.deletedAt === null)
          .map(({ assignedRole }) => ({ assignedRole })),
      ),
    );
  Object.defineProperty(prismaClient, 'ssoProvider', { value: { findMany } });
  Object.defineProperty(prismaClient, 'user', { value: { findUnique: userFindUnique } });
  Object.defineProperty(prismaClient, 'member', { value: { findMany: memberFindMany } });
  return { prismaClient, findMany, userFindUnique, memberFindMany };
};

// Stands in for `ctx.context.internalAdapter.findVerificationValue`: plaintext identifier in, row out — the
// real function's hashing/secondaryStorage lookup is transparent to callers, so no need to reproduce it here.
const fakeFindVerificationValue = (entries: { identifier: string; value: string }[] = []) =>
  vi.fn(async (identifier: string) => entries.find((entry) => entry.identifier === identifier) ?? null);

const blockedSetup = () =>
  buildPrisma({
    providers: [providerFixture()],
    user: { id: 'user-1' },
    members: [memberFixture(memberRolePermissions)],
  });

describe('rejectSsoRequiredPasswordAuth', () => {
  it('blocks a non-owner member on a matched domain', async () => {
    const { prismaClient } = blockedSetup();
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@example.com' }, isMainAppOwnerCapableRole),
    ).rejects.toBeInstanceOf(APIError);
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@example.com' }, isMainAppOwnerCapableRole),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
      body: { message: SSO_REQUIRED_MESSAGE },
    });
  });

  it('blocks a subdomain email against a parent-domain provider', async () => {
    const { prismaClient } = blockedSetup();
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@corp.example.com' }, isMainAppOwnerCapableRole),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
    });
  });

  it('blocks a non-owner member of a nested-domain org when a parent-domain org matches first', async () => {
    const { prismaClient } = buildPrisma({
      providers: [
        providerFixture(),
        providerFixture({ id: 'sso-2', providerId: 'org-2', organizationId: 'org-2', domain: 'sub.example.com' }),
      ],
      user: { id: 'user-1' },
      members: [memberFixture(memberRolePermissions, 'org-2')],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@x.sub.example.com' }, isMainAppOwnerCapableRole),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
      body: { message: SSO_REQUIRED_MESSAGE },
    });
  });

  it('allows a member who is owner-capable or absent in every matching org', async () => {
    const { prismaClient } = buildPrisma({
      providers: [
        providerFixture(),
        providerFixture({ id: 'sso-2', providerId: 'org-2', organizationId: 'org-2', domain: 'sub.example.com' }),
      ],
      user: { id: 'user-1' },
      members: [memberFixture(ownerRolePermissions, 'org-2')],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@x.sub.example.com' }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
  });

  it('allows an owner-capable member of one matching org who is a plain member of another', async () => {
    const { prismaClient } = buildPrisma({
      providers: [
        providerFixture(),
        providerFixture({ id: 'sso-2', providerId: 'org-2', organizationId: 'org-2', domain: 'sub.example.com' }),
      ],
      user: { id: 'user-1' },
      members: [memberFixture(memberRolePermissions, 'org-1'), memberFixture(ownerRolePermissions, 'org-2')],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@x.sub.example.com' }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
  });

  it('blocks a plain member of every matching org', async () => {
    const { prismaClient } = buildPrisma({
      providers: [
        providerFixture(),
        providerFixture({ id: 'sso-2', providerId: 'org-2', organizationId: 'org-2', domain: 'sub.example.com' }),
      ],
      user: { id: 'user-1' },
      members: [memberFixture(memberRolePermissions, 'org-1'), memberFixture(memberRolePermissions, 'org-2')],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@x.sub.example.com' }, isMainAppOwnerCapableRole),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
    });
  });

  it('checks a duplicated organization across matching providers once', async () => {
    const { prismaClient, memberFindMany } = buildPrisma({
      providers: [providerFixture(), providerFixture({ id: 'sso-2', providerId: 'org-1b', domain: 'sub.example.com' })],
      user: { id: 'user-1' },
      members: [memberFixture(memberRolePermissions)],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@sub.example.com' }, isMainAppOwnerCapableRole),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
    });
    expect(memberFindMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ where: { userId: 'user-1', organizationId: { in: ['org-1'] }, deletedAt: null } }),
    );
  });

  it('normalizes the email before matching and user lookup', async () => {
    const { prismaClient, userFindUnique } = blockedSetup();
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: '  Alice@Example.COM ' }, isMainAppOwnerCapableRole),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
    });
    expect(userFindUnique).toHaveBeenCalledWith({ where: { email: 'alice@example.com' }, select: { id: true } });
  });

  it('allows an owner-capable member on the matched domain', async () => {
    const { prismaClient } = buildPrisma({
      providers: [providerFixture()],
      user: { id: 'user-1' },
      members: [memberFixture(ownerRolePermissions)],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'owner@example.com' }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
  });

  it('allows a non-member on the matched domain', async () => {
    const { prismaClient } = buildPrisma({ providers: [providerFixture()], user: { id: 'user-1' }, members: [] });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'bob@example.com' }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
  });

  it('allows a soft-deleted member on the matched domain', async () => {
    const { prismaClient } = buildPrisma({
      providers: [providerFixture()],
      user: { id: 'user-1' },
      members: [memberFixture(memberRolePermissions, 'org-1', new Date())],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@example.com' }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
  });

  it('allows an unknown email without a member lookup', async () => {
    const { prismaClient, memberFindMany } = buildPrisma({ providers: [providerFixture()], user: null });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'ghost@example.com' }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
    expect(memberFindMany).not.toHaveBeenCalled();
  });

  it('allows an unrelated domain without a user lookup', async () => {
    const { prismaClient, userFindUnique } = buildPrisma({
      providers: [providerFixture()],
      user: { id: 'user-1' },
      members: [memberFixture(memberRolePermissions)],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@other.com' }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['required=false', providerFixture({ required: false })],
    ['enabled=false', providerFixture({ enabled: false })],
    ['organizationId=null', providerFixture({ organizationId: null })],
  ])('allows a matched member when the provider has %s', async (_label, provider) => {
    const { prismaClient } = buildPrisma({
      providers: [provider],
      user: { id: 'user-1' },
      members: [memberFixture(memberRolePermissions)],
    });
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@example.com' }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
  });

  it('queries only required, enabled and domain-verified providers', async () => {
    const { prismaClient, findMany } = blockedSetup();
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 'alice@example.com' }, isMainAppOwnerCapableRole),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { required: true, enabled: true, organizationId: { not: null }, domainVerifiedAt: { not: null } },
    });
  });

  it('is a no-op without an email in the body', async () => {
    const { prismaClient, findMany } = blockedSetup();
    await expect(rejectSsoRequiredPasswordAuth(prismaClient, {}, isMainAppOwnerCapableRole)).resolves.toBeUndefined();
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, undefined, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
    await expect(
      rejectSsoRequiredPasswordAuth(prismaClient, { email: 42 }, isMainAppOwnerCapableRole),
    ).resolves.toBeUndefined();
    expect(findMany).not.toHaveBeenCalled();
  });
});

const resetSetup = (members = [memberFixture(memberRolePermissions)]) =>
  buildPrisma({
    providers: [providerFixture()],
    user: { id: 'user-1', email: 'alice@example.com' },
    members,
  });

// The real resolver is keyed on the same plaintext `reset-password:<token>` identifier the gate builds; hashing
// and any secondaryStorage lookup happen inside better-auth, invisibly to this fake and to the gate itself.
const resetTokenEntries = [{ identifier: 'reset-password:tok-1', value: 'user-1' }];

describe('rejectSsoRequiredPasswordReset', () => {
  it('blocks a pre-flip token minted for a blocked member', async () => {
    const { prismaClient } = resetSetup();
    await expect(
      rejectSsoRequiredPasswordReset(
        prismaClient,
        { token: 'tok-1' },
        undefined,
        isMainAppOwnerCapableRole,
        fakeFindVerificationValue(resetTokenEntries),
      ),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
      body: { message: SSO_REQUIRED_MESSAGE },
    });
  });

  it('blocks a token passed via query when the body has none', async () => {
    const { prismaClient } = resetSetup();
    await expect(
      rejectSsoRequiredPasswordReset(
        prismaClient,
        { newPassword: 'hunter22hunter22' },
        { token: 'tok-1' },
        isMainAppOwnerCapableRole,
        fakeFindVerificationValue(resetTokenEntries),
      ),
    ).rejects.toMatchObject({ status: 'FORBIDDEN' });
  });

  it('allows an owner-capable member to redeem their token', async () => {
    const { prismaClient } = resetSetup([memberFixture(ownerRolePermissions)]);
    await expect(
      rejectSsoRequiredPasswordReset(
        prismaClient,
        { token: 'tok-1' },
        undefined,
        isMainAppOwnerCapableRole,
        fakeFindVerificationValue(resetTokenEntries),
      ),
    ).resolves.toBeUndefined();
  });

  it('allows an unknown token without a user lookup', async () => {
    const { prismaClient, userFindUnique } = resetSetup();
    await expect(
      rejectSsoRequiredPasswordReset(
        prismaClient,
        { token: 'tok-2' },
        undefined,
        isMainAppOwnerCapableRole,
        fakeFindVerificationValue(resetTokenEntries),
      ),
    ).resolves.toBeUndefined();
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it('allows a token whose user no longer exists without a provider lookup', async () => {
    const { prismaClient, findMany } = buildPrisma({ providers: [providerFixture()], user: null });
    await expect(
      rejectSsoRequiredPasswordReset(
        prismaClient,
        { token: 'tok-1' },
        undefined,
        isMainAppOwnerCapableRole,
        fakeFindVerificationValue(resetTokenEntries),
      ),
    ).resolves.toBeUndefined();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('is a no-op without a token', async () => {
    const { prismaClient } = resetSetup();
    const findVerificationValue = fakeFindVerificationValue(resetTokenEntries);
    await expect(
      rejectSsoRequiredPasswordReset(prismaClient, {}, undefined, isMainAppOwnerCapableRole, findVerificationValue),
    ).resolves.toBeUndefined();
    await expect(
      rejectSsoRequiredPasswordReset(
        prismaClient,
        undefined,
        undefined,
        isMainAppOwnerCapableRole,
        findVerificationValue,
      ),
    ).resolves.toBeUndefined();
    await expect(
      rejectSsoRequiredPasswordReset(
        prismaClient,
        { token: 42 },
        undefined,
        isMainAppOwnerCapableRole,
        findVerificationValue,
      ),
    ).resolves.toBeUndefined();
    expect(findVerificationValue).not.toHaveBeenCalled();
  });
});

describe('createAuthClient sso required-mode wiring', () => {
  it('blocks /sign-in/email for a blocked member through the before hook', async () => {
    const { prismaClient } = blockedSetup();
    const auth = createAuthClient({ prismaClient });
    await expect(
      auth.options.hooks?.before?.({ path: '/sign-in/email', body: { email: 'alice@example.com' } }),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
      body: { message: SSO_REQUIRED_MESSAGE },
    });
  });

  it.each(['/forget-password', '/request-password-reset'])(
    'does not gate %s so the uniform anti-enumeration response is preserved',
    async (path) => {
      const { prismaClient } = blockedSetup();
      const auth = createAuthClient({ prismaClient });
      await expect(
        auth.options.hooks?.before?.({ path, body: { email: 'alice@example.com' } }),
      ).resolves.toBeUndefined();
    },
  );

  it('allows /sign-in/email for an owner-capable member through the before hook', async () => {
    const { prismaClient } = buildPrisma({
      providers: [providerFixture()],
      user: { id: 'user-1' },
      members: [memberFixture(ownerRolePermissions)],
    });
    const auth = createAuthClient({ prismaClient });
    await expect(
      auth.options.hooks?.before?.({ path: '/sign-in/email', body: { email: 'owner@example.com' } }),
    ).resolves.toBeUndefined();
  });

  it('blocks /reset-password for a blocked member token through the before hook', async () => {
    const { prismaClient } = resetSetup();
    const auth = createAuthClient({ prismaClient });
    await expect(
      auth.options.hooks?.before?.({
        path: '/reset-password',
        body: { token: 'tok-1' },
        context: { internalAdapter: { findVerificationValue: fakeFindVerificationValue(resetTokenEntries) } },
      }),
    ).rejects.toMatchObject({
      status: 'FORBIDDEN',
      body: { message: SSO_REQUIRED_MESSAGE },
    });
  });

  // Mints and redeems a token through the real handlers (no hand-seeded row) so it's hashed and stored for real.
  it('rejects /reset-password through the http handler before the token is consumed', async () => {
    const email = 'alice@example.com';
    const tables: Tables = {
      user: [
        {
          id: 'user-1',
          email,
          emailVerified: true,
          name: 'user-1',
          firstName: 'user-1',
          lastName: 'user-1',
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-01'),
        },
      ],
      account: [
        {
          id: 'cred-user-1',
          userId: 'user-1',
          providerId: 'credential',
          accountId: 'user-1',
          password: 'original-password-hash',
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-01'),
        },
      ],
      session: [],
      verification: [],
      invitation: [],
      member: [
        {
          id: 'member-user-1',
          userId: 'user-1',
          organizationId: 'org-1',
          deletedAt: null,
          assignedRole: { rolePermissions: memberRolePermissions },
        },
      ],
      ssoProvider: [fakeProviderRow({ domain: 'example.com', organizationId: 'org-1', enabled: true, required: true })],
    };
    const sentTokens: string[] = [];
    const auth = createAuthClient({
      prismaClient: buildDatabase(tables),
      relaxRateLimit: true,
      relaxBreachCheck: true,
      sendResetPassword: async ({ token }) => {
        sentTokens.push(token);
      },
    });
    const post = (path: string, body: Row) =>
      auth.handler(
        new Request(`${FAKE_ORIGIN}/api/v1/auth/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: FAKE_ORIGIN },
          body: JSON.stringify(body),
        }),
      );

    const requested = await post('request-password-reset', { email });
    const token = sentTokens[0];
    if (!token) throw new Error(`no reset email was sent (request-password-reset answered ${requested.status})`);
    const redeemed = await post('reset-password', { newPassword: 'a-brand-new-password-42', token });
    expect(redeemed.status).toBe(403);
  });

  it('rejects /sign-in/email through the http handler before credential verification', async () => {
    const { prismaClient, userFindUnique } = blockedSetup();
    const auth = createAuthClient({ prismaClient, relaxRateLimit: true });
    const response = await auth.handler(
      new Request('http://localhost:3000/api/v1/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: 'alice@example.com', password: 'correct horse battery staple' }),
      }),
    );
    expect(response.status).toBe(403);
    expect(userFindUnique).toHaveBeenCalledWith({ where: { email: 'alice@example.com' }, select: { id: true } });
  });
});
