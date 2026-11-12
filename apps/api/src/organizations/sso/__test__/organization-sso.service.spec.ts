import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DiscoveryError } from '@better-auth/sso';
import { Prisma } from '@repo/database';
import { decryptSsoClientSecret, ENTRA_MULTI_TENANT_ISSUER_MESSAGE, isEncryptedSsoClientSecret } from '@repo/sso';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthType } from '../../../auth/identity-context';
import type { ContextService } from '../../../common/context/context.service';
import type { SsoProviderCreate, SsoProviderWrite } from '../organization-sso.repository';
import { OrganizationSsoService, ssoProviderIdForOrganization } from '../organization-sso.service';
import { SsoDomainTxtLookupError } from '../sso-domain-txt-resolver';

const ORG_ID = 'org-1';
const PROVIDER_ID = ssoProviderIdForOrganization(ORG_ID);
const TEST_PEPPER = 'test-better-auth-secret-at-least-32-chars-long';

// getSsoSecretPepper() reads BETTER_AUTH_SECRET directly from process.env; stubbed file-wide since
// every build() constructs a real OrganizationSsoService.
beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_SECRET', TEST_PEPPER);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const rowFixture = (overrides: Record<string, unknown> = {}) => ({
  id: 'row-1',
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  oidcConfig: JSON.stringify({
    issuer: 'https://idp.example.com',
    clientId: 'client-1',
    clientSecret: 'secret-1',
    discoveryEndpoint: 'https://idp.example.com/.well-known/openid-configuration',
  }),
  samlConfig: null,
  providerId: PROVIDER_ID,
  userId: 'u1',
  organizationId: ORG_ID,
  enabled: true,
  required: false,
  domainVerificationToken: 'tok-1',
  domainVerifiedAt: new Date('2026-01-01'),
  domainSupersededAt: null,
  rolesClaimName: null,
  lastRoleSyncVerifiedAt: null,
  lastRoleSyncClaimValue: null,
  lastRoleSyncResolvedRoleId: null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-02'),
  ...overrides,
});

const discoveredFor = (issuer: string) => ({
  issuer,
  discoveryEndpoint: `${issuer}/.well-known/openid-configuration`,
  authorizationEndpoint: `${issuer}/authorize`,
  tokenEndpoint: `${issuer}/token`,
  jwksEndpoint: `${issuer}/jwks`,
  userInfoEndpoint: `${issuer}/userinfo`,
  tokenEndpointAuthentication: 'client_secret_basic' as const,
});

function build(
  opts: {
    permitted?: boolean;
    existing?: unknown;
    txtRecords?: string[][];
    txtError?: Error;
    registerError?: Error;
    discoveryError?: Error;
    apiKeyAuth?: boolean;
    actorOwnerCapable?: boolean;
    providers?: unknown[];
    mappings?: unknown[];
    mappingRow?: unknown;
    role?: { id: string; isOwnerCapable: boolean };
    rolesById?: Record<string, { isOwnerCapable?: boolean; name?: string } | 'not-found'>;
  } = {},
) {
  const repo = {
    findByProviderId: vi.fn().mockResolvedValue(opts.existing ?? null),
    findAllVerified: vi.fn().mockResolvedValue(opts.providers ?? []),
    markDomainVerified: vi.fn().mockResolvedValue(1),
    update: vi.fn((_providerId: string, data: SsoProviderWrite) => {
      const base = opts.existing ?? rowFixture({ domainVerifiedAt: null });
      return Promise.resolve({ ...(base as Record<string, unknown>), ...data });
    }),
    updateAndUnlinkAccounts: vi.fn((_providerId: string, data: SsoProviderWrite) => {
      const base = opts.existing ?? rowFixture({ domainVerifiedAt: null });
      return Promise.resolve({ ...(base as Record<string, unknown>), ...data });
    }),
    create: vi.fn((data: SsoProviderCreate) => Promise.resolve({ ...rowFixture({ domainVerifiedAt: null }), ...data })),
    delete: vi.fn().mockResolvedValue(rowFixture()),
    deleteWithLinkedAccounts: vi.fn().mockResolvedValue([{ count: 0 }, rowFixture()]),
  };
  const ctx = {
    organizationId: ORG_ID,
    identity: opts.apiKeyAuth ? { authType: AuthType.ApiKey, user: { id: 'api-key-user' } } : { authType: AuthType.Session },
    requirePermission: vi.fn(() => {
      if (opts.permitted === false) throw new ForbiddenException('missing permission');
    }),
    buildAuditPayload: vi.fn(() => ({ triggeredBy: 'u1', triggeredByEmail: 'a@example.com', organizationId: ORG_ID })),
  } as unknown as ContextService;
  const registerSSOProvider = opts.registerError
    ? vi.fn().mockRejectedValue(opts.registerError)
    : vi.fn().mockResolvedValue(rowFixture());
  const authClient = { api: { registerSSOProvider } };
  const discover = opts.discoveryError
    ? vi.fn().mockRejectedValue(opts.discoveryError)
    : vi.fn((issuer: string) => Promise.resolve(discoveredFor(issuer)));
  const resolveTxt = opts.txtError
    ? vi.fn().mockRejectedValue(opts.txtError)
    : vi.fn().mockResolvedValue(opts.txtRecords ?? []);
  const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const roleMappings = {
    findAllForProvider: vi.fn().mockResolvedValue(opts.mappings ?? []),
    findByIdForProvider: vi.fn().mockResolvedValue(opts.mappingRow ?? null),
    upsert: vi.fn().mockImplementation((_providerId: string, externalValue: string, internalRoleId: string) =>
      Promise.resolve({
        id: 'mapping-1',
        externalValue,
        internalRoleId,
        internalRole: { name: 'Billing Manager' },
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      }),
    ),
    delete: vi.fn().mockResolvedValue(undefined),
  };
  const rbac = {
    getRoleById: vi.fn().mockImplementation(async (roleId: string) => {
      if (opts.rolesById) {
        const fixture = opts.rolesById[roleId];
        if (fixture === 'not-found' || fixture === undefined) throw new NotFoundException('Role not found');
        return { id: roleId, name: fixture.name ?? roleId, isOwnerCapable: fixture.isOwnerCapable ?? false };
      }
      return opts.role ?? { id: roleId, isOwnerCapable: false };
    }),
    isOwnerCapable: vi.fn(() => opts.actorOwnerCapable ?? false),
  };
  const service = new OrganizationSsoService(
    repo as never,
    ctx,
    authClient as never,
    discover,
    { resolveTxt },
    logger as never,
    roleMappings as never,
    rbac as never,
  );
  return { service, repo, ctx, logger, registerSSOProvider, discover, resolveTxt, roleMappings, rbac };
}

const upsertDto = (overrides: Record<string, unknown> = {}) => ({
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  clientId: 'client-1',
  clientSecret: 'secret-1',
  ...overrides,
});

describe('permission gate', () => {
  it('rejects getProvider without configure-sso', async () => {
    const { service, repo } = build({ permitted: false });
    await expect(service.getProvider()).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.findByProviderId).not.toHaveBeenCalled();
  });

  it('rejects upsertProvider without configure-sso', async () => {
    const { service, repo, registerSSOProvider } = build({ permitted: false });
    await expect(service.upsertProvider({}, upsertDto())).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.update).not.toHaveBeenCalled();
    expect(registerSSOProvider).not.toHaveBeenCalled();
  });

  it('rejects deleteProvider without configure-sso', async () => {
    const { service, repo } = build({ permitted: false });
    await expect(service.deleteProvider()).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.deleteWithLinkedAccounts).not.toHaveBeenCalled();
  });

  it('gates on organization:configure-sso', async () => {
    const { service, ctx } = build({ existing: rowFixture() });
    await service.getProvider();
    expect(ctx.requirePermission).toHaveBeenCalledWith('organization', 'configure-sso');
  });
});

describe('checkSsoDomain', () => {
  it('returns true for an exact domain match on an enabled verified provider', async () => {
    const { service, repo } = build({ providers: [rowFixture()] });
    await expect(service.checkSsoDomain('user@example.com')).resolves.toEqual({ ssoAvailable: true });
    expect(repo.findAllVerified).toHaveBeenCalled();
  });

  it('returns false for a match on a disabled provider', async () => {
    const { service } = build({ providers: [rowFixture({ enabled: false })] });
    await expect(service.checkSsoDomain('user@example.com')).resolves.toEqual({ ssoAvailable: false });
  });

  it('returns false when no verified provider exists, however many unverified claims there are', async () => {
    const { service } = build({ providers: [] });
    await expect(service.checkSsoDomain('victim@example.com')).resolves.toEqual({ ssoAvailable: false });
  });

  it('only ever reads verified providers', async () => {
    const { service, repo } = build({ providers: [rowFixture()] });
    await service.checkSsoDomain('user@example.com');
    expect(repo.findAllVerified).toHaveBeenCalledTimes(1);
  });

  it('returns true for a subdomain of an enabled provider domain', async () => {
    const { service } = build({ providers: [rowFixture()] });
    await expect(service.checkSsoDomain('user@corp.example.com')).resolves.toEqual({ ssoAvailable: true });
  });

  it('answers for the longest matching verified domain', async () => {
    const parent = rowFixture({ providerId: 'org-parent', enabled: true });
    const child = rowFixture({ providerId: 'org-child', domain: 'eu.example.com', enabled: false });
    const { service } = build({ providers: [parent, child] });
    await expect(service.checkSsoDomain('user@eu.example.com')).resolves.toEqual({ ssoAvailable: false });
  });

  it('returns false for a subdomain of a disabled provider domain', async () => {
    const { service } = build({ providers: [rowFixture({ enabled: false })] });
    await expect(service.checkSsoDomain('user@corp.example.com')).resolves.toEqual({ ssoAvailable: false });
  });

  it('returns false for an unknown domain', async () => {
    const { service } = build({ providers: [rowFixture()] });
    await expect(service.checkSsoDomain('user@gmail.com')).resolves.toEqual({ ssoAvailable: false });
  });

  it('does not treat a shared suffix without a label boundary as a match', async () => {
    const { service } = build({ providers: [rowFixture()] });
    await expect(service.checkSsoDomain('user@notexample.com')).resolves.toEqual({ ssoAvailable: false });
  });

  it('normalizes the email before matching', async () => {
    const { service } = build({ providers: [rowFixture()] });
    await expect(service.checkSsoDomain('  User@EXAMPLE.COM  ')).resolves.toEqual({ ssoAvailable: true });
  });

  it('returns false for a value without a domain part', async () => {
    const { service, repo } = build();
    await expect(service.checkSsoDomain('not-an-email')).resolves.toEqual({ ssoAvailable: false });
    expect(repo.findAllVerified).not.toHaveBeenCalled();
  });

  it('does not require a permission', async () => {
    const { service, ctx } = build();
    await service.checkSsoDomain('user@example.com');
    expect(ctx.requirePermission).not.toHaveBeenCalled();
  });
});

describe('upsertProvider domain guardrails', () => {
  it('rejects consumer email domains with 400', async () => {
    const { service, repo } = build();
    await expect(service.upsertProvider({}, upsertDto({ domain: 'gmail.com' }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repo.update).not.toHaveBeenCalled();
  });

  it.each(['co.uk', 'com.au', 'github.io', 's3.amazonaws.com'])('rejects public suffix %s with 400', async (domain) => {
    const { service, repo, registerSSOProvider } = build();
    await expect(service.upsertProvider({}, upsertDto({ domain }))).rejects.toBeInstanceOf(BadRequestException);
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('allows a registrable domain under a multi-label public suffix', async () => {
    const { service, repo } = build({ existing: rowFixture() });
    await service.upsertProvider({}, upsertDto({ domain: 'acme.co.uk' }));
    expect(repo.updateAndUnlinkAccounts.mock.calls[0][1].domain).toBe('acme.co.uk');
  });

  it('lets an organization claim a domain another organization already verified, as an unverified claim', async () => {
    const { service, repo } = build({ providers: [rowFixture({ providerId: 'org-other' })] });
    await expect(service.upsertProvider({}, upsertDto())).resolves.toMatchObject({
      domainVerification: { status: 'pending' },
    });
    expect(repo.update).toHaveBeenCalled();
  });

  it('allows re-configuring the same domain for the same organization', async () => {
    const { service } = build({ existing: rowFixture() });
    await expect(service.upsertProvider({}, upsertDto())).resolves.toMatchObject({ domain: 'example.com' });
  });

  it('normalizes the domain before checks', async () => {
    const { service, repo } = build({ existing: rowFixture() });
    await service.upsertProvider({}, upsertDto({ domain: '  Example.COM ' }));
    expect(repo.update.mock.calls[0][1]).toMatchObject({ enabled: true });
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
  });
});

describe('upsertProvider create path', () => {
  it('requires clientSecret on first configuration', async () => {
    const { service, registerSSOProvider } = build();
    await expect(service.upsertProvider({}, upsertDto({ clientSecret: undefined }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(registerSSOProvider).not.toHaveBeenCalled();
  });

  it('rejects a non-HTTPS issuer on first configuration before discovery or registration', async () => {
    const { service, repo, discover, registerSSOProvider } = build();
    const rejection = expect(
      service.upsertProvider({}, upsertDto({ issuer: 'http://127.0.0.1:5556/dex' })),
    ).rejects;
    await rejection.toBeInstanceOf(BadRequestException);
    await rejection.toThrow('OIDC issuer must use HTTPS');
    expect(discover).not.toHaveBeenCalled();
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('registers with skipDiscovery and locally discovered endpoints, then persists org scoping', async () => {
    const { service, repo, registerSSOProvider, discover } = build();
    await service.upsertProvider({ cookie: 'session' }, upsertDto());
    expect(discover).toHaveBeenCalledWith('https://idp.example.com');
    expect(registerSSOProvider).toHaveBeenCalledTimes(1);
    const call = registerSSOProvider.mock.calls[0][0];
    expect(call.headers).toEqual({ cookie: 'session' });
    expect(call.body).toMatchObject({
      providerId: PROVIDER_ID,
      issuer: 'https://idp.example.com',
      domain: 'example.com',
      oidcConfig: {
        clientId: 'client-1',
        skipDiscovery: true,
        discoveryEndpoint: 'https://idp.example.com/.well-known/openid-configuration',
        authorizationEndpoint: 'https://idp.example.com/authorize',
        tokenEndpoint: 'https://idp.example.com/token',
        jwksEndpoint: 'https://idp.example.com/jwks',
        userInfoEndpoint: 'https://idp.example.com/userinfo',
        tokenEndpointAuthentication: 'client_secret_basic',
      },
    });
    expect(isEncryptedSsoClientSecret(call.body.oidcConfig.clientSecret)).toBe(true);
    expect(decryptSsoClientSecret(TEST_PEPPER, call.body.oidcConfig.clientSecret)).toBe('secret-1');
    expect(repo.update).toHaveBeenCalledWith(PROVIDER_ID, {
      organizationId: ORG_ID,
      enabled: false,
      required: false,
      rolesClaimName: null,
      domainVerificationToken: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it('starts every new provider unverified with SSO disabled', async () => {
    const { service } = build();
    await expect(service.upsertProvider({}, upsertDto())).resolves.toMatchObject({
      enabled: false,
      required: false,
      domainVerification: { status: 'pending', verifiedAt: null },
    });
  });

  it('maps a unique-constraint race during registration to 409', async () => {
    const registerError = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`providerId`)',
      {
        code: 'P2002',
        clientVersion: 'test',
      },
    );
    const { service, repo } = build({ registerError });
    const rejection = expect(service.upsertProvider({}, upsertDto())).rejects;
    await rejection.toBeInstanceOf(ConflictException);
    await rejection.toThrow('already configured for this organization');
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rethrows unexpected register failures unchanged', async () => {
    const registerError = new Error('connect ECONNREFUSED db:5432');
    const { service, repo } = build({ registerError });
    await expect(service.upsertProvider({}, upsertDto())).rejects.toBe(registerError);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('maps discovery failures to a curated 400 without registering or echoing the raw error', async () => {
    const { service, repo, registerSSOProvider } = build({ discoveryError: new Error('getaddrinfo ENOTFOUND idp') });
    const rejection = expect(service.upsertProvider({}, upsertDto())).rejects;
    await rejection.toBeInstanceOf(BadRequestException);
    await rejection.toThrow('Could not discover the OIDC configuration');
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it.each([
    ['issuer_mismatch', 'reverse-proxy hostname mismatch'],
    ['discovery_incomplete', 'missing required fields'],
    ['discovery_invalid_url', 'invalid or uses an unsupported'],
    ['discovery_private_host', 'not publicly routable'],
  ] as const)('maps DiscoveryError code %s to its curated message, never the raw error', async (code, expectedFragment) => {
    const { service, registerSSOProvider } = build({
      discoveryError: new DiscoveryError(code, 'raw internal detail that must never reach the client'),
    });
    const error: unknown = await service.upsertProvider({}, upsertDto()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).message).toContain(expectedFragment);
    expect((error as BadRequestException).message).not.toContain('raw internal detail');
    expect(registerSSOProvider).not.toHaveBeenCalled();
  });

  it('falls back to the generic message for a DiscoveryError code it does not curate', async () => {
    const { service } = build({ discoveryError: new DiscoveryError('discovery_timeout', 'timed out') });
    const rejection = expect(service.upsertProvider({}, upsertDto())).rejects;
    await rejection.toBeInstanceOf(BadRequestException);
    await rejection.toThrow('Could not discover the OIDC configuration');
  });

  it('requests only openid/email/profile scopes, dropping offline_access, for a generic OIDC provider', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider({}, upsertDto());
    const { scopes } = registerSSOProvider.mock.calls[0][0].body.oidcConfig;
    expect(scopes).toEqual(['openid', 'email', 'profile']);
  });

  it('requests only openid/email/profile scopes for a Google-shaped issuer too, since no provider needs offline_access', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider({}, upsertDto({ issuer: 'https://accounts.google.com' }));
    const { scopes } = registerSSOProvider.mock.calls[0][0].body.oidcConfig;
    expect(scopes).toEqual(['openid', 'email', 'profile']);
  });

  it('rolls back the registered row when org scoping fails', async () => {
    const { service, repo } = build();
    repo.update.mockRejectedValue(new Error('db down'));
    await expect(service.upsertProvider({}, upsertDto())).rejects.toThrow('db down');
    expect(repo.delete).toHaveBeenCalledWith(PROVIDER_ID);
  });
});

describe('upsertProvider Entra multi-tenant issuer guardrail', () => {
  it.each(['common', 'organizations'])('rejects the unsubstituted %s discovery issuer with an actionable message', async (segment) => {
    const { service, discover, registerSSOProvider } = build();
    const rejection = expect(
      service.upsertProvider({}, upsertDto({ issuer: `https://login.microsoftonline.com/${segment}/v2.0` })),
    ).rejects;
    await rejection.toBeInstanceOf(BadRequestException);
    await rejection.toThrow(ENTRA_MULTI_TENANT_ISSUER_MESSAGE);
    expect(discover).not.toHaveBeenCalled();
    expect(registerSSOProvider).not.toHaveBeenCalled();
  });

  it('allows a tenant-specific Entra issuer through to discovery', async () => {
    const { service, discover } = build();
    await service.upsertProvider(
      {},
      upsertDto({ issuer: 'https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0' }),
    );
    expect(discover).toHaveBeenCalledWith('https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0');
  });

  it('rejects the placeholder issuer on an update path before touching the row', async () => {
    const { service, repo, discover } = build({ existing: rowFixture() });
    await expect(
      service.upsertProvider({}, upsertDto({ issuer: 'https://login.microsoftonline.com/common/v2.0' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(discover).not.toHaveBeenCalled();
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
  });
});

describe('upsertProvider required/enabled consistency', () => {
  it('rejects required=true with enabled=false with 400', async () => {
    const { service, repo, registerSSOProvider } = build({ existing: rowFixture() });
    const rejection = expect(service.upsertProvider({}, upsertDto({ enabled: false, required: true }))).rejects;
    await rejection.toBeInstanceOf(BadRequestException);
    await rejection.toThrow('must be enabled to require SSO');
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rejects enabling SSO on first configuration because the domain cannot be verified yet', async () => {
    const { service, repo, registerSSOProvider } = build();
    const rejection = expect(service.upsertProvider({}, upsertDto({ enabled: true }))).rejects;
    await rejection.toBeInstanceOf(BadRequestException);
    await rejection.toThrow('Verify the domain before enabling or requiring SSO');
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rejects enabling SSO while the domain is pending verification', async () => {
    const { service, repo } = build({ existing: rowFixture({ domainVerifiedAt: null, enabled: false }) });
    await expect(service.upsertProvider({}, upsertDto({ enabled: true }))).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rejects requiring SSO while the domain is pending verification', async () => {
    const { service, repo } = build({ existing: rowFixture({ domainVerifiedAt: null, enabled: false }) });
    await expect(service.upsertProvider({}, upsertDto({ required: true }))).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rejects enabling SSO while the domain was displaced by another organization', async () => {
    const existing = rowFixture({ domainVerifiedAt: null, domainSupersededAt: new Date('2026-02-01'), enabled: false });
    const { service } = build({ existing });
    await expect(service.upsertProvider({}, upsertDto({ enabled: true }))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps an unverified provider disabled and not required when the flags are omitted', async () => {
    const { service, repo } = build({ existing: rowFixture({ domainVerifiedAt: null, enabled: false }) });
    await service.upsertProvider({}, upsertDto({ clientId: 'client-2' }));
    expect(repo.update.mock.calls[0][1]).toMatchObject({ enabled: false, required: false });
  });

  it('rejects disabling the provider while required is preserved from the existing row', async () => {
    const { service, repo } = build({ existing: rowFixture({ required: true }) });
    await expect(service.upsertProvider({}, upsertDto({ enabled: false }))).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rejects requiring sso while the existing row is disabled', async () => {
    const { service, repo } = build({ existing: rowFixture({ enabled: false }) });
    await expect(service.upsertProvider({}, upsertDto({ required: true }))).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('allows requiring sso when enabling in the same request', async () => {
    const { service, repo } = build({ existing: rowFixture({ enabled: false }) });
    await service.upsertProvider({}, upsertDto({ enabled: true, required: true }));
    expect(repo.update.mock.calls[0][1]).toMatchObject({ enabled: true, required: true });
  });
});

describe('upsertProvider under api-key auth', () => {
  it('creates the provider directly, owned by the key user, without a Better Auth session', async () => {
    const { service, repo, registerSSOProvider } = build({ apiKeyAuth: true });
    await service.upsertProvider({}, upsertDto());
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.create).toHaveBeenCalledTimes(1);
    const data = repo.create.mock.calls[0][0];
    expect(data).toMatchObject({
      providerId: PROVIDER_ID,
      userId: 'api-key-user',
      organizationId: ORG_ID,
      enabled: false,
      required: false,
    });
    expect(data.domainVerificationToken).toMatch(/^[0-9a-f]{64}$/);
  });

  it('stores the same oidcConfig shape Better Auth writes, with the secret encrypted', async () => {
    const { service, repo } = build({ apiKeyAuth: true });
    await service.upsertProvider({}, upsertDto({ clientSecret: 'plain-secret' }));
    const stored = JSON.parse(repo.create.mock.calls[0][0].oidcConfig);
    expect(Object.keys(stored).sort()).toEqual(
      [
        'authorizationEndpoint',
        'clientId',
        'clientSecret',
        'discoveryEndpoint',
        'issuer',
        'jwksEndpoint',
        'overrideUserInfo',
        'scopes',
        'tokenEndpoint',
        'tokenEndpointAuthentication',
        'userInfoEndpoint',
      ].sort(),
    );
    expect(stored.clientSecret).not.toBe('plain-secret');
    expect(isEncryptedSsoClientSecret(stored.clientSecret)).toBe(true);
  });

  it('still requires the configure-sso permission', async () => {
    const { service, repo } = build({ apiKeyAuth: true, permitted: false });
    await expect(service.upsertProvider({}, upsertDto())).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('maps a duplicate provider to 409', async () => {
    const { service, repo } = build({ apiKeyAuth: true });
    repo.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' }),
    );
    await expect(service.upsertProvider({}, upsertDto())).rejects.toBeInstanceOf(ConflictException);
  });

  it('updates an existing provider and deletes it', async () => {
    const { service, repo } = build({ apiKeyAuth: true, existing: rowFixture() });
    await service.upsertProvider({}, upsertDto({ enabled: false }));
    expect(repo.update).toHaveBeenCalled();
    await service.deleteProvider();
    expect(repo.deleteWithLinkedAccounts).toHaveBeenCalled();
  });
});

describe('upsertProvider update path', () => {
  const updatedOidcConfig = (repo: ReturnType<typeof build>['repo']) => {
    const { oidcConfig } = repo.update.mock.calls[0][1];
    return JSON.parse(oidcConfig ?? '');
  };
  const unlinkedOidcConfig = (repo: ReturnType<typeof build>['repo']) => {
    const { oidcConfig } = repo.updateAndUnlinkAccounts.mock.calls[0][1];
    return JSON.parse(oidcConfig ?? '');
  };

  it('updates in place with the stored secret when clientSecret is omitted on a config change', async () => {
    const { service, repo, registerSSOProvider } = build({ existing: rowFixture() });
    await service.upsertProvider({}, upsertDto({ clientSecret: undefined, clientId: 'client-2' }));
    expect(repo.delete).not.toHaveBeenCalled();
    expect(registerSSOProvider).not.toHaveBeenCalled();
    const oidcConfig = updatedOidcConfig(repo);
    expect(isEncryptedSsoClientSecret(oidcConfig.clientSecret)).toBe(true);
    expect(decryptSsoClientSecret(TEST_PEPPER, oidcConfig.clientSecret)).toBe('secret-1');
    expect(oidcConfig.clientId).toBe('client-2');
  });

  it('updates in place with the new secret when clientSecret is provided', async () => {
    const { service, repo } = build({ existing: rowFixture() });
    await service.upsertProvider({}, upsertDto({ clientSecret: 'secret-2' }));
    expect(decryptSsoClientSecret(TEST_PEPPER, updatedOidcConfig(repo).clientSecret)).toBe('secret-2');
  });

  it('preserves enabled when omitted', async () => {
    const { service, repo } = build({ existing: rowFixture({ enabled: false }) });
    await service.upsertProvider({}, upsertDto());
    expect(repo.update.mock.calls[0][1]).toMatchObject({ enabled: false, required: false });
  });

  it('preserves required when omitted', async () => {
    const { service, repo } = build({ existing: rowFixture({ required: true }) });
    await service.upsertProvider({}, upsertDto());
    expect(repo.update.mock.calls[0][1]).toMatchObject({ enabled: true, required: true });
  });

  it('replaces the idp through the account-unlinking write when the issuer changes', async () => {
    const { service, repo, registerSSOProvider } = build({ existing: rowFixture() });
    await service.upsertProvider(
      { cookie: 'session' },
      upsertDto({ issuer: 'https://new-idp.example.com', clientSecret: undefined }),
    );
    expect(repo.delete).not.toHaveBeenCalled();
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.updateAndUnlinkAccounts).toHaveBeenCalledTimes(1);
    const [providerId, data] = repo.updateAndUnlinkAccounts.mock.calls[0];
    expect(providerId).toBe(PROVIDER_ID);
    expect(data).toMatchObject({
      organizationId: ORG_ID,
      issuer: 'https://new-idp.example.com',
      domain: 'example.com',
    });
    const written = JSON.parse(data.oidcConfig);
    expect(isEncryptedSsoClientSecret(written.clientSecret)).toBe(true);
    expect(decryptSsoClientSecret(TEST_PEPPER, written.clientSecret)).toBe('secret-1');
    const { clientSecret: _clientSecret, ...rest } = written;
    expect(rest).toEqual({
      issuer: 'https://new-idp.example.com',
      clientId: 'client-1',
      skipDiscovery: true,
      scopes: ['openid', 'email', 'profile'],
      discoveryEndpoint: 'https://new-idp.example.com/.well-known/openid-configuration',
      authorizationEndpoint: 'https://new-idp.example.com/authorize',
      tokenEndpoint: 'https://new-idp.example.com/token',
      jwksEndpoint: 'https://new-idp.example.com/jwks',
      userInfoEndpoint: 'https://new-idp.example.com/userinfo',
      tokenEndpointAuthentication: 'client_secret_basic',
    });
  });

  it('preserves unrecognized stored oidc fields on a config change', async () => {
    const existing = rowFixture({
      oidcConfig: JSON.stringify({ clientId: 'client-1', clientSecret: 'secret-1', pkce: true }),
    });
    const { service, repo } = build({ existing });
    await service.upsertProvider({}, upsertDto({ issuer: 'https://new-idp.example.com' }));
    expect(unlinkedOidcConfig(repo).pkce).toBe(true);
  });

  it('preserves enabled and required on an issuer change', async () => {
    const { service, repo } = build({ existing: rowFixture({ required: true }) });
    await service.upsertProvider({}, upsertDto({ issuer: 'https://new-idp.example.com' }));
    const data = repo.updateAndUnlinkAccounts.mock.calls[0][1];
    expect(data.enabled).toBe(true);
    expect(data.required).toBe(true);
  });

  it('rejects an issuer change without any client secret before touching the row', async () => {
    const { service, repo, registerSSOProvider } = build({ existing: rowFixture({ oidcConfig: null }) });
    await expect(
      service.upsertProvider({}, upsertDto({ issuer: 'https://new-idp.example.com', clientSecret: undefined })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
    expect(registerSSOProvider).not.toHaveBeenCalled();
  });

  it('resets verification, rotates the token, disables SSO and unlinks accounts when the domain changes', async () => {
    const { service, repo, registerSSOProvider } = build({ existing: rowFixture({ enabled: true, required: true }) });
    await service.upsertProvider({}, upsertDto({ domain: 'new.example.com' }));
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    const data = repo.updateAndUnlinkAccounts.mock.calls[0][1];
    expect(data).toMatchObject({
      domain: 'new.example.com',
      enabled: false,
      required: false,
      domainVerifiedAt: null,
      domainSupersededAt: null,
    });
    expect(data.domainVerificationToken).toMatch(/^[0-9a-f]{64}$/);
    expect(data.domainVerificationToken).not.toBe('tok-1');
  });

  it('rejects enabling SSO in the same request that changes the domain', async () => {
    const { service, repo } = build({ existing: rowFixture() });
    await expect(
      service.upsertProvider({}, upsertDto({ domain: 'new.example.com', enabled: true })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
  });

  it('does not call better-auth when the config is unchanged', async () => {
    const { service, registerSSOProvider } = build({ existing: rowFixture() });
    await service.upsertProvider({}, upsertDto());
    expect(registerSSOProvider).not.toHaveBeenCalled();
  });

  it('rethrows unexpected update failures unchanged', async () => {
    const updateError = new Error('db down');
    const { service, repo } = build({ existing: rowFixture() });
    repo.updateAndUnlinkAccounts.mockRejectedValue(updateError);
    await expect(service.upsertProvider({}, upsertDto({ issuer: 'https://new-idp.example.com' }))).rejects.toBe(
      updateError,
    );
  });

  it('keeps the existing row untouched when discovery fails on a config change', async () => {
    const { service, repo, registerSSOProvider } = build({
      existing: rowFixture(),
      discoveryError: new Error('discovery failed'),
    });
    await expect(
      service.upsertProvider({}, upsertDto({ issuer: 'https://new-idp.example.com' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
  });

  it('discovers the new issuer once, before updating the row', async () => {
    const { service, repo, discover } = build({ existing: rowFixture() });
    await service.upsertProvider({}, upsertDto({ issuer: 'https://new-idp.example.com' }));
    expect(discover).toHaveBeenCalledTimes(1);
    expect(discover).toHaveBeenCalledWith('https://new-idp.example.com');
    expect(discover.mock.invocationCallOrder[0]).toBeLessThan(repo.updateAndUnlinkAccounts.mock.invocationCallOrder[0]);
  });

  it('re-links an orphaned row missing organizationId', async () => {
    const { service, repo } = build({ existing: rowFixture({ organizationId: null }) });
    await service.upsertProvider({}, upsertDto());
    expect(repo.update.mock.calls[0][1].organizationId).toBe(ORG_ID);
  });

  it('allows a rolesClaimName-only update to a provider whose stored issuer is non-HTTPS (e.g. a local-dev fixture)', async () => {
    const existing = rowFixture({
      issuer: 'http://127.0.0.1:5556/dex',
      oidcConfig: JSON.stringify({
        issuer: 'http://127.0.0.1:5556/dex',
        clientId: 'client-1',
        clientSecret: 'secret-1',
        discoveryEndpoint: 'http://127.0.0.1:5556/dex/.well-known/openid-configuration',
      }),
    });
    const { service, repo, discover } = build({ existing });
    await expect(
      service.upsertProvider({}, upsertDto({ issuer: 'http://127.0.0.1:5556/dex', rolesClaimName: 'app_roles' })),
    ).resolves.toMatchObject({ issuer: 'http://127.0.0.1:5556/dex' });
    // The HTTPS guard never fires for this unchanged issuer; discovery still runs (rolesClaimName changed the
    // config), proving the fix is specifically about not rejecting the stored value, not skipping discovery.
    expect(discover).toHaveBeenCalledWith('http://127.0.0.1:5556/dex');
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
    const written = JSON.parse(repo.update.mock.calls[0][1].oidcConfig);
    expect(written.mapping).toEqual({ id: 'sub', email: 'email', name: 'name', extraFields: { app_roles: 'app_roles' } });
  });

  it('still rejects changing a stored non-HTTPS issuer to a new non-HTTPS value', async () => {
    const existing = rowFixture({ issuer: 'http://127.0.0.1:5556/dex' });
    const { service, repo, discover, registerSSOProvider } = build({ existing });
    const rejection = expect(
      service.upsertProvider({}, upsertDto({ issuer: 'http://other-dex.internal:5556/dex' })),
    ).rejects;
    await rejection.toBeInstanceOf(BadRequestException);
    await rejection.toThrow('OIDC issuer must use HTTPS');
    expect(discover).not.toHaveBeenCalled();
    expect(registerSSOProvider).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
  });
});

describe('response redaction', () => {
  it('never returns a clientSecret key from getProvider', async () => {
    const { service } = build({ existing: rowFixture() });
    const result = await service.getProvider();
    expect(Object.keys(result)).not.toContain('clientSecret');
    expect(result.clientId).toBe('client-1');
  });

  it('returns the verification block with the record to publish', async () => {
    const { service } = build({ existing: rowFixture() });
    await expect(service.getProvider()).resolves.toMatchObject({
      domainVerification: {
        status: 'verified',
        recordName: '_hydraos-sso.example.com',
        recordValue: 'hydraos-sso-verification=tok-1',
        verifiedAt: new Date('2026-01-01'),
      },
    });
  });

  it('reports pending and superseded states', async () => {
    const pending = build({ existing: rowFixture({ domainVerifiedAt: null }) });
    await expect(pending.service.getProvider()).resolves.toMatchObject({ domainVerification: { status: 'pending' } });
    const superseded = build({
      existing: rowFixture({ domainVerifiedAt: null, domainSupersededAt: new Date('2026-02-01') }),
    });
    await expect(superseded.service.getProvider()).resolves.toMatchObject({
      domainVerification: { status: 'superseded', verifiedAt: null },
    });
  });

  it('generates and persists a token for a row that has none', async () => {
    const { service, repo } = build({ existing: rowFixture({ domainVerificationToken: null }) });
    repo.update.mockImplementation((_id: string, data: SsoProviderWrite) =>
      Promise.resolve({ ...rowFixture({ domainVerificationToken: null }), ...data }),
    );
    const result = await service.getProvider();
    expect(repo.update).toHaveBeenCalledWith(PROVIDER_ID, { domainVerificationToken: expect.any(String) });
    expect(result.domainVerification.recordValue).toMatch(/^hydraos-sso-verification=[0-9a-f]{64}$/);
  });

  it('never returns a clientSecret key from upsertProvider', async () => {
    const { service } = build({ existing: rowFixture() });
    const result = await service.upsertProvider({}, upsertDto());
    expect(Object.keys(result)).not.toContain('clientSecret');
    expect(JSON.stringify(result)).not.toContain('secret-1');
  });

  it('answers 404 rather than an empty 200 when no provider is configured', async () => {
    const { service } = build();
    await expect(service.getProvider()).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('rolesClaimName', () => {
  it('sets rolesClaimName on first configuration', async () => {
    const { service, repo } = build();
    await service.upsertProvider({}, upsertDto({ rolesClaimName: 'roles' }));
    expect(repo.update.mock.calls[0][1]).toMatchObject({ rolesClaimName: 'roles' });
  });

  it('keeps the stored rolesClaimName when omitted on update', async () => {
    const { service, repo } = build({ existing: rowFixture({ rolesClaimName: 'roles' }) });
    await service.upsertProvider({}, upsertDto());
    expect(repo.update.mock.calls[0][1]).toMatchObject({ rolesClaimName: 'roles' });
  });

  it('clears rolesClaimName when explicitly set to null', async () => {
    const { service, repo } = build({ existing: rowFixture({ rolesClaimName: 'roles' }) });
    await service.upsertProvider({}, upsertDto({ rolesClaimName: null }));
    expect(repo.update.mock.calls[0][1]).toMatchObject({ rolesClaimName: null });
  });

  it('carries rolesClaimName through a config-changing update', async () => {
    const { service, repo } = build({ existing: rowFixture({ rolesClaimName: 'roles' }) });
    await service.upsertProvider({}, upsertDto({ issuer: 'https://new-idp.example.com', rolesClaimName: 'app_roles' }));
    expect(repo.updateAndUnlinkAccounts.mock.calls[0][1]).toMatchObject({ rolesClaimName: 'app_roles' });
  });

  it('returns rolesClaimName from getProvider', async () => {
    const { service } = build({ existing: rowFixture({ rolesClaimName: 'roles' }) });
    await expect(service.getProvider()).resolves.toMatchObject({ rolesClaimName: 'roles' });
  });

  it('writes oidcConfig.mapping.extraFields for the claim name on first registration, so better-auth forwards it to provisionUser', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider({}, upsertDto({ rolesClaimName: 'roles' }));
    const { mapping } = registerSSOProvider.mock.calls[0][0].body.oidcConfig;
    expect(mapping).toEqual({ id: 'sub', email: 'email', name: 'name', extraFields: { roles: 'roles' } });
  });

  it('omits oidcConfig.mapping when no claim name is configured', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider({}, upsertDto());
    expect(registerSSOProvider.mock.calls[0][0].body.oidcConfig.mapping).toBeUndefined();
  });

  it('omits oidcConfig.userInfoEndpoint when a claim name is configured, so @better-auth/sso reads ' +
    'extraFields from the verified ID token (Cognito never exposes cognito:groups via userinfo)', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider({}, upsertDto({ rolesClaimName: 'roles' }));
    expect(registerSSOProvider.mock.calls[0][0].body.oidcConfig.userInfoEndpoint).toBeUndefined();
  });

  it('maps emailVerified to the xms_edov claim for an Entra issuer and reads it from the ID token', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider({}, upsertDto({ issuer: 'https://login.microsoftonline.com/tenant-1/v2.0' }));
    const oidcConfig = registerSSOProvider.mock.calls[0][0].body.oidcConfig;
    expect(oidcConfig.mapping).toEqual({ id: 'sub', email: 'email', name: 'name', emailVerified: 'xms_edov' });
    expect(oidcConfig.userInfoEndpoint).toBeUndefined();
  });

  it('keeps the roles claim extraFields next to the xms_edov mapping for an Entra issuer', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider(
      {},
      upsertDto({ issuer: 'https://login.microsoftonline.com/tenant-1/v2.0', rolesClaimName: 'roles' }),
    );
    expect(registerSSOProvider.mock.calls[0][0].body.oidcConfig.mapping).toEqual({
      id: 'sub',
      email: 'email',
      name: 'name',
      emailVerified: 'xms_edov',
      extraFields: { roles: 'roles' },
    });
  });

  it('does not map emailVerified for a non-Entra issuer', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider({}, upsertDto({ rolesClaimName: 'roles' }));
    expect(registerSSOProvider.mock.calls[0][0].body.oidcConfig.mapping).not.toHaveProperty('emailVerified');
  });

  it('keeps oidcConfig.userInfoEndpoint when no claim name is configured', async () => {
    const { service, registerSSOProvider } = build();
    await service.upsertProvider({}, upsertDto());
    expect(registerSSOProvider.mock.calls[0][0].body.oidcConfig.userInfoEndpoint).toBe('https://idp.example.com/userinfo');
  });

  it('a rolesClaimName-only change still rewrites oidcConfig.mapping, even though no other config field changed', async () => {
    const { service, repo } = build({ existing: rowFixture({ rolesClaimName: null }) });
    await service.upsertProvider({}, upsertDto({ rolesClaimName: 'app_roles' }));
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
    const written = JSON.parse(repo.update.mock.calls[0][1].oidcConfig);
    expect(written.mapping).toEqual({ id: 'sub', email: 'email', name: 'name', extraFields: { app_roles: 'app_roles' } });
  });
});

describe('role mapping CRUD', () => {
  it('rejects listing without configure-sso', async () => {
    const { service, roleMappings } = build({ permitted: false });
    await expect(service.listRoleMappings()).rejects.toBeInstanceOf(ForbiddenException);
    expect(roleMappings.findAllForProvider).not.toHaveBeenCalled();
  });

  it('404s listing when no provider is configured', async () => {
    const { service } = build();
    await expect(service.listRoleMappings()).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists mappings for the configured provider', async () => {
    const { service, roleMappings } = build({
      existing: rowFixture(),
      mappings: [
        {
          id: 'mapping-1',
          externalValue: 'Admin',
          internalRoleId: 'role-admin',
          internalRole: { name: 'Admin' },
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-02'),
        },
      ],
    });
    await expect(service.listRoleMappings()).resolves.toEqual([
      {
        id: 'mapping-1',
        externalValue: 'Admin',
        internalRoleId: 'role-admin',
        internalRoleName: 'Admin',
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
    ]);
    expect(roleMappings.findAllForProvider).toHaveBeenCalledWith(PROVIDER_ID);
  });

  it('404s upsert when no provider is configured', async () => {
    const { service } = build();
    await expect(
      service.upsertRoleMapping({ externalValue: 'Admin', internalRoleId: 'role-admin' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('upserts a mapping under api-key auth', async () => {
    const { service, roleMappings } = build({
      apiKeyAuth: true,
      existing: rowFixture(),
      role: { id: 'role-admin', isOwnerCapable: false },
    });
    await service.upsertRoleMapping({ externalValue: 'Admin', internalRoleId: 'role-admin' });
    expect(roleMappings.upsert).toHaveBeenCalledWith(PROVIDER_ID, 'Admin', 'role-admin');
  });

  it('rejects mapping to an owner-capable role with 403 when the actor is not owner-capable', async () => {
    const { service, roleMappings, rbac } = build({
      existing: rowFixture(),
      role: { id: 'role-owner', isOwnerCapable: true },
    });
    const rejection = expect(
      service.upsertRoleMapping({ externalValue: 'Admin', internalRoleId: 'role-owner' }),
    ).rejects;
    await rejection.toBeInstanceOf(ForbiddenException);
    await rejection.toThrow('Only an owner');
    expect(roleMappings.upsert).not.toHaveBeenCalled();
    expect(rbac.getRoleById).toHaveBeenCalledWith('role-owner', ORG_ID);
  });

  it('lets an owner-capable actor map a claim value to an owner-capable role', async () => {
    const { service, roleMappings } = build({
      existing: rowFixture(),
      role: { id: 'role-owner', isOwnerCapable: true },
      actorOwnerCapable: true,
    });
    await service.upsertRoleMapping({ externalValue: 'Admin', internalRoleId: 'role-owner' });
    expect(roleMappings.upsert).toHaveBeenCalledWith(PROVIDER_ID, 'Admin', 'role-owner');
  });

  it('upserts a mapping to a non-owner-capable role and writes an audit line', async () => {
    const { service, roleMappings, ctx, logger } = build({
      existing: rowFixture(),
      role: { id: 'role-admin', isOwnerCapable: false },
    });
    const result = await service.upsertRoleMapping({ externalValue: '  Admin  ', internalRoleId: 'role-admin' });
    expect(roleMappings.upsert).toHaveBeenCalledWith(PROVIDER_ID, 'Admin', 'role-admin');
    expect(result).toMatchObject({ externalValue: 'Admin', internalRoleId: 'role-admin', internalRoleName: 'Billing Manager' });
    expect(ctx.buildAuditPayload).toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('actor=a@example.com'));
  });

  it('404s delete when the mapping does not exist for this provider', async () => {
    const { service, roleMappings } = build({ existing: rowFixture() });
    await expect(service.deleteRoleMapping('missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(roleMappings.delete).not.toHaveBeenCalled();
  });

  it('deletes a mapping under api-key auth', async () => {
    const { service, roleMappings } = build({
      apiKeyAuth: true,
      existing: rowFixture(),
      mappingRow: { id: 'mapping-1', externalValue: 'Admin' },
    });
    await service.deleteRoleMapping('mapping-1');
    expect(roleMappings.delete).toHaveBeenCalledWith('mapping-1');
  });

  it('deletes an existing mapping and writes an audit line', async () => {
    const { service, roleMappings, ctx, logger } = build({
      existing: rowFixture(),
      mappingRow: { id: 'mapping-1', externalValue: 'Admin' },
    });
    await expect(service.deleteRoleMapping('mapping-1')).resolves.toEqual({ success: true });
    expect(roleMappings.delete).toHaveBeenCalledWith('mapping-1');
    expect(ctx.buildAuditPayload).toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('actor=a@example.com'));
  });
});

describe('deleteProvider', () => {
  it('returns 404 when no provider is configured', async () => {
    const { service, repo } = build();
    await expect(service.deleteProvider()).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.deleteWithLinkedAccounts).not.toHaveBeenCalled();
  });

  it('deletes the provider with its linked sso accounts and writes an audit line', async () => {
    const { service, repo, ctx, logger } = build({ existing: rowFixture() });
    await expect(service.deleteProvider()).resolves.toEqual({ success: true });
    expect(repo.deleteWithLinkedAccounts).toHaveBeenCalledWith(PROVIDER_ID);
    expect(repo.delete).not.toHaveBeenCalled();
    expect(ctx.buildAuditPayload).toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('actor=a@example.com'));
  });
});

describe('upsertProvider audit', () => {
  it('writes an audit line on configure', async () => {
    const { service, ctx, logger } = build({ existing: rowFixture() });
    await service.upsertProvider({}, upsertDto());
    expect(ctx.buildAuditPayload).toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('actor=a@example.com'));
  });
});

describe('verifyDomain', () => {
  const unverified = () => rowFixture({ domainVerifiedAt: null });
  const RECORD = 'hydraos-sso-verification=tok-1';

  it('requires configure-sso and accepts api-key auth', async () => {
    const denied = build({ permitted: false, existing: unverified() });
    await expect(denied.service.verifyDomain()).rejects.toBeInstanceOf(ForbiddenException);
    expect(denied.resolveTxt).not.toHaveBeenCalled();
    const apiKey = build({ apiKeyAuth: true, existing: unverified() });
    await apiKey.service.verifyDomain();
    expect(apiKey.resolveTxt).toHaveBeenCalled();
    expect(apiKey.ctx.requirePermission).toHaveBeenCalledWith('organization', 'configure-sso');
  });

  it('answers 404 when no provider is configured', async () => {
    const { service, resolveTxt } = build();
    await expect(service.verifyDomain()).rejects.toBeInstanceOf(NotFoundException);
    expect(resolveTxt).not.toHaveBeenCalled();
  });

  it('queries the _hydraos-sso name and marks the domain verified when the record matches', async () => {
    const { service, repo, resolveTxt, logger } = build({ existing: unverified(), txtRecords: [[RECORD]] });
    const result = await service.verifyDomain();
    expect(resolveTxt).toHaveBeenCalledWith('_hydraos-sso.example.com');
    expect(result).toMatchObject({
      status: 'verified',
      recordName: '_hydraos-sso.example.com',
      recordValue: RECORD,
      reason: null,
      verifiedAt: expect.any(Date),
    });
    expect(repo.markDomainVerified).toHaveBeenCalledWith(PROVIDER_ID, 'example.com', 'tok-1', result.verifiedAt);
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('actor=a@example.com'));
  });

  it('accepts a record split into chunks among unrelated TXT records', async () => {
    const { service, repo } = build({
      existing: unverified(),
      txtRecords: [['v=spf1 -all'], ['hydraos-sso-verification=', 'tok-1']],
    });
    await expect(service.verifyDomain()).resolves.toMatchObject({ status: 'verified' });
    expect(repo.markDomainVerified).toHaveBeenCalled();
  });

  it('answers pending with the record to publish when no TXT record exists', async () => {
    const { service, repo } = build({
      existing: unverified(),
      txtError: new SsoDomainTxtLookupError('not-found', 'No TXT record exists'),
    });
    await expect(service.verifyDomain()).resolves.toMatchObject({
      status: 'pending',
      recordName: '_hydraos-sso.example.com',
      recordValue: RECORD,
      reason: expect.stringContaining('No TXT record was found'),
      verifiedAt: null,
    });
    expect(repo.markDomainVerified).not.toHaveBeenCalled();
  });

  it('answers pending when the record carries another value', async () => {
    const { service, repo } = build({ existing: unverified(), txtRecords: [['hydraos-sso-verification=other']] });
    await expect(service.verifyDomain()).resolves.toMatchObject({
      status: 'pending',
      reason: expect.stringContaining('none carries the expected value'),
    });
    expect(repo.markDomainVerified).not.toHaveBeenCalled();
  });

  it('answers failed with a reason when DNS cannot be queried, without echoing the raw error', async () => {
    const { service, repo, logger } = build({
      existing: unverified(),
      txtError: new SsoDomainTxtLookupError('unavailable', 'The DNS lookup timed out'),
    });
    await expect(service.verifyDomain()).resolves.toMatchObject({
      status: 'failed',
      reason: 'The DNS lookup timed out. Try again shortly.',
    });
    expect(repo.markDomainVerified).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('treats an unexpected resolver error as failed with a generic reason', async () => {
    const { service } = build({ existing: unverified(), txtError: new Error('boom: secret detail') });
    const result = await service.verifyDomain();
    expect(result).toMatchObject({ status: 'failed' });
    expect(result.reason).not.toContain('secret detail');
  });

  it('is idempotent for an already verified domain and makes no DNS call', async () => {
    const { service, resolveTxt, repo } = build({ existing: rowFixture() });
    await expect(service.verifyDomain()).resolves.toMatchObject({
      status: 'verified',
      verifiedAt: new Date('2026-01-01'),
    });
    expect(resolveTxt).not.toHaveBeenCalled();
    expect(repo.markDomainVerified).not.toHaveBeenCalled();
  });

  it('maps losing a concurrent verification race to 409', async () => {
    const { service, repo } = build({ existing: unverified(), txtRecords: [[RECORD]] });
    repo.markDomainVerified.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields: (`domain`)', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(service.verifyDomain()).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses verification when the domain/token changed (or the provider was deleted) between the read and the write', async () => {
    // Simulates a concurrent upsertProvider changing domain/token between the DNS read and the write.
    const { service, repo } = build({ existing: unverified(), txtRecords: [[RECORD]] });
    repo.markDomainVerified.mockResolvedValue(0);
    await expect(service.verifyDomain()).rejects.toBeInstanceOf(ConflictException);
    await expect(service.verifyDomain()).rejects.toThrow('The provider changed while verifying; try again');
    expect(repo.markDomainVerified).toHaveBeenCalledWith(PROVIDER_ID, 'example.com', 'tok-1', expect.any(Date));
  });

  it('re-verifies a provider displaced by another organization', async () => {
    const displaced = rowFixture({ domainVerifiedAt: null, domainSupersededAt: new Date('2026-02-01') });
    const { service, repo } = build({ existing: displaced, txtRecords: [[RECORD]] });
    await expect(service.verifyDomain()).resolves.toMatchObject({ status: 'verified' });
    expect(repo.markDomainVerified).toHaveBeenCalled();
  });
});

describe('testConnection', () => {
  it('requires configure-sso and accepts api-key auth', async () => {
    const denied = build({ permitted: false, existing: rowFixture() });
    await expect(denied.service.testConnection()).rejects.toBeInstanceOf(ForbiddenException);
    expect(denied.discover).not.toHaveBeenCalled();

    const apiKey = build({ apiKeyAuth: true, existing: rowFixture() });
    await apiKey.service.testConnection();
    expect(apiKey.discover).toHaveBeenCalled();
  });

  it('answers 404 when no provider is configured', async () => {
    const { service, discover } = build();
    await expect(service.testConnection()).rejects.toBeInstanceOf(NotFoundException);
    expect(discover).not.toHaveBeenCalled();
  });

  it('live re-checks discovery (never cached) and reports ok with overallStatus ok when everything is healthy', async () => {
    const { service, discover } = build({
      existing: rowFixture({ rolesClaimName: null }),
    });

    const result = await service.testConnection();

    expect(discover).toHaveBeenCalledWith('https://idp.example.com');
    expect(result.discovery).toEqual({ ok: true, error: null });
    expect(result.overallStatus).toBe('ok');
  });

  it('reports discovery failure without throwing, and overallStatus discovery-failed', async () => {
    const { service } = build({
      existing: rowFixture(),
      discoveryError: new Error('getaddrinfo ENOTFOUND idp'),
    });

    const result = await service.testConnection();

    expect(result.discovery.ok).toBe(false);
    expect(result.discovery.error).toContain('Could not discover the OIDC configuration');
    expect(result.overallStatus).toBe('discovery-failed');
  });

  it('reports the Entra multi-tenant placeholder issuer as a discovery failure without calling discovery', async () => {
    const { service, discover } = build({
      existing: rowFixture({ issuer: 'https://login.microsoftonline.com/common/v2.0' }),
    });

    const result = await service.testConnection();

    expect(discover).not.toHaveBeenCalled();
    expect(result.discovery).toEqual({ ok: false, error: ENTRA_MULTI_TENANT_ISSUER_MESSAGE });
    expect(result.overallStatus).toBe('discovery-failed');
  });

  it('reports role-mapping not-configured when no claim name is set', async () => {
    const { service } = build({ existing: rowFixture({ rolesClaimName: null }), mappings: [] });
    const result = await service.testConnection();
    expect(result.roleMapping).toMatchObject({
      claimNameConfigured: false,
      mappingCount: 0,
      status: 'not-configured',
      lastVerifiedAt: null,
      lastResolvedRoleName: null,
    });
  });

  it('reports role-mapping not-configured when a claim name is set but no mappings exist yet', async () => {
    const { service } = build({ existing: rowFixture({ rolesClaimName: 'roles' }), mappings: [] });
    const result = await service.testConnection();
    expect(result.roleMapping).toMatchObject({ claimNameConfigured: true, mappingCount: 0, status: 'not-configured' });
  });

  it('reports configured-untested when mappings exist but no resolution has ever succeeded', async () => {
    const { service } = build({
      existing: rowFixture({ rolesClaimName: 'roles', lastRoleSyncVerifiedAt: null }),
      mappings: [{ id: 'm1', internalRoleId: 'role-admin' }],
      rolesById: { 'role-admin': { isOwnerCapable: false } },
    });
    const result = await service.testConnection();
    expect(result.roleMapping).toMatchObject({ claimNameConfigured: true, mappingCount: 1, status: 'configured-untested' });
  });

  it('reports configured-and-verified with the last verified timestamp and resolved role name', async () => {
    const verifiedAt = new Date('2026-03-01');
    const { service } = build({
      existing: rowFixture({
        rolesClaimName: 'roles',
        lastRoleSyncVerifiedAt: verifiedAt,
        lastRoleSyncClaimValue: 'Admin',
        lastRoleSyncResolvedRoleId: 'role-admin',
      }),
      mappings: [{ id: 'm1', internalRoleId: 'role-admin' }],
      rolesById: { 'role-admin': { isOwnerCapable: false, name: 'Admin' } },
    });

    const result = await service.testConnection();

    expect(result.roleMapping).toMatchObject({
      status: 'configured-and-verified',
      lastVerifiedAt: verifiedAt,
      lastResolvedRoleName: 'Admin',
    });
  });

  it('never returns the raw claim value in the response', async () => {
    const { service } = build({
      existing: rowFixture({
        rolesClaimName: 'roles',
        lastRoleSyncVerifiedAt: new Date('2026-03-01'),
        lastRoleSyncClaimValue: 'super-secret-claim-value',
        lastRoleSyncResolvedRoleId: 'role-admin',
      }),
      mappings: [{ id: 'm1', internalRoleId: 'role-admin' }],
      rolesById: { 'role-admin': { name: 'Admin' } },
    });

    const result = await service.testConnection();

    expect(JSON.stringify(result)).not.toContain('super-secret-claim-value');
  });

  it('reports hasOwnerCapableMapping without failing the overall status when a mapping targets an owner-capable role', async () => {
    const { service } = build({
      existing: rowFixture({ rolesClaimName: 'roles' }),
      mappings: [
        { id: 'm1', internalRoleId: 'role-admin' },
        { id: 'm2', internalRoleId: 'role-owner' },
      ],
      rolesById: { 'role-admin': { isOwnerCapable: false }, 'role-owner': { isOwnerCapable: true } },
    });

    const result = await service.testConnection();

    expect(result.roleMapping.hasOwnerCapableMapping).toBe(true);
    expect(result.overallStatus).toBe('ok');
  });

  it('tolerates a mapping that points at a role no longer visible in the catalog', async () => {
    const { service } = build({
      existing: rowFixture({ rolesClaimName: 'roles' }),
      mappings: [{ id: 'm1', internalRoleId: 'role-gone' }],
      rolesById: { 'role-gone': 'not-found' },
    });

    const result = await service.testConnection();

    expect(result.roleMapping.hasOwnerCapableMapping).toBe(false);
    expect(result.overallStatus).toBe('ok');
  });

  it('null lastResolvedRoleName when the previously resolved role no longer exists', async () => {
    const { service } = build({
      existing: rowFixture({
        rolesClaimName: 'roles',
        lastRoleSyncVerifiedAt: new Date('2026-03-01'),
        lastRoleSyncResolvedRoleId: 'role-gone',
      }),
      mappings: [{ id: 'm1', internalRoleId: 'role-admin' }],
      rolesById: { 'role-admin': {}, 'role-gone': 'not-found' },
    });

    const result = await service.testConnection();

    expect(result.roleMapping.lastResolvedRoleName).toBeNull();
  });

  it('discovery-failed takes priority over overallStatus even when role mapping is otherwise invalid', async () => {
    const { service } = build({
      existing: rowFixture({ rolesClaimName: 'roles' }),
      discoveryError: new Error('unreachable'),
      mappings: [{ id: 'm1', internalRoleId: 'role-owner' }],
      rolesById: { 'role-owner': { isOwnerCapable: true } },
    });

    const result = await service.testConnection();

    expect(result.overallStatus).toBe('discovery-failed');
  });
});

describe('upsertProvider while a role mapping grants an owner-capable role', () => {
  const ownerMapped = (actorOwnerCapable: boolean) =>
    build({
      existing: rowFixture(),
      mappings: [{ id: 'm1', internalRoleId: 'role-owner' }],
      rolesById: { 'role-owner': { isOwnerCapable: true } },
      actorOwnerCapable,
    });

  it('rejects an issuer change from a non-owner-capable actor before touching the row', async () => {
    const { service, repo } = ownerMapped(false);
    await expect(
      service.upsertProvider({}, upsertDto({ issuer: 'https://attacker-idp.example.com' })),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.updateAndUnlinkAccounts).not.toHaveBeenCalled();
  });

  it('rejects a client credential change from a non-owner-capable actor', async () => {
    const { service, repo } = ownerMapped(false);
    await expect(service.upsertProvider({}, upsertDto({ clientSecret: 'rotated' }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('still lets a non-owner-capable actor toggle enabled and required', async () => {
    const { service, repo } = ownerMapped(false);
    await service.upsertProvider({}, upsertDto({ enabled: false }));
    expect(repo.update).toHaveBeenCalled();
  });

  it('lets an owner-capable actor change the issuer', async () => {
    const { service, repo } = ownerMapped(true);
    await service.upsertProvider({}, upsertDto({ issuer: 'https://new-idp.example.com' }));
    expect(repo.updateAndUnlinkAccounts).toHaveBeenCalledTimes(1);
    expect(repo.update).not.toHaveBeenCalled();
  });
});
