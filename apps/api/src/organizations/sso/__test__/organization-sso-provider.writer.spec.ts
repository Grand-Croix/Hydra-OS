// Proves the provider writer refuses an http issuer unless its option is on, and that the operator seed and a request body cannot turn it on.
// Setup: a real writer over the real repository of a testing module with a Prisma double; discovery makes no network call.
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type UpsertOrganizationSsoProviderRequest,
  UpsertOrganizationSsoProviderRequestSchema,
} from '@repo/api-client';
import { RbacService } from '@repo/auth/rbac';
import type { SsoProvider } from '@repo/database';
import { encryptSsoClientSecret, isEncryptedSsoClientSecret, type SsoOidcDiscovery } from '@repo/sso';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { seedOperatorSsoProvider } from '../../../common/bootstrap/seed-operator-sso';
import { PrismaClient } from '../../../prisma/prisma.client';
import {
  OrganizationSsoProviderWriter,
  type SsoProviderWriterOptions,
  storedConfigForwardsClaim,
} from '../organization-sso-provider.writer';
import { OrganizationSsoRepository, type SsoProviderWrite } from '../organization-sso.repository';
import { SsoRoleMappingsRepository } from '../sso-role-mapping.repository';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const PEPPER = 'test-better-auth-secret-at-least-32-chars-long';
const OTHER_PEPPER = 'secret-of-an-earlier-allocation-at-least-32-chars';
const HTTP_ISSUER = 'http://127.0.0.1:5556/dex';
const HTTPS_MESSAGE = 'OIDC issuer must use HTTPS';

const discover: SsoOidcDiscovery = (issuer) =>
  Promise.resolve({
    issuer,
    discoveryEndpoint: `${issuer}/.well-known/openid-configuration`,
    authorizationEndpoint: `${issuer}/authorize`,
    tokenEndpoint: `${issuer}/token`,
    jwksEndpoint: `${issuer}/jwks`,
    userInfoEndpoint: `${issuer}/userinfo`,
    tokenEndpointAuthentication: 'client_secret_basic',
  });

const row = (overrides: Partial<SsoProvider> = {}): SsoProvider => ({
  id: 'row-1',
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  oidcConfig: JSON.stringify({ clientId: 'c', clientSecret: encryptSsoClientSecret(PEPPER, 's') }),
  samlConfig: null,
  providerId: `org-${ORG_ID}`,
  userId: null,
  organizationId: ORG_ID,
  enabled: true,
  required: false,
  exactDomain: false,
  defaultRoleId: null,
  strict: false,
  breakGlassUserId: null,
  demoteOnMissingClaim: false,
  sessionsValidFrom: new Date('2026-01-01'),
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

function makePrisma() {
  return {
    organization: { findUnique: vi.fn().mockResolvedValue({ id: ORG_ID }) },
    ssoProvider: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(({ data }: { data: Partial<SsoProvider> }) => Promise.resolve(row({ ...data }))),
      update: vi.fn(({ data }: { data: Partial<SsoProvider> }) => Promise.resolve(row({ ...data }))),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    account: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    $transaction: vi.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
  };
}

async function makeWriter(options?: SsoProviderWriterOptions) {
  const prisma = makePrisma();
  const moduleRef = await Test.createTestingModule({
    providers: [OrganizationSsoRepository, { provide: PrismaClient, useValue: prisma }],
  }).compile();
  const repository = moduleRef.get(OrganizationSsoRepository);
  const logger = { warn: vi.fn() };
  const writer =
    options === undefined
      ? new OrganizationSsoProviderWriter(repository, discover, logger, PEPPER)
      : new OrganizationSsoProviderWriter(repository, discover, logger, PEPPER, options);
  return { writer, prisma, logger };
}

const newConfigInput = { issuer: HTTP_ISSUER, clientId: 'c', clientSecret: 's', rolesClaimName: null };

describe('OrganizationSsoProviderWriter http issuer option', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses an http issuer for a new provider', async () => {
    const { writer } = await makeWriter();

    await expect(writer.buildNewConfig(newConfigInput)).rejects.toThrow(HTTPS_MESSAGE);
  });

  it.each([{}, { allowHttpIssuer: false }, { allowHttpIssuer: undefined }])(
    'refuses an http issuer when the option is %j',
    async (options) => {
      const { writer } = await makeWriter(options);

      await expect(writer.buildNewConfig(newConfigInput)).rejects.toThrow(HTTPS_MESSAGE);
      expect(() =>
        writer.planUpdate(row(), { issuer: 'http://idp.example.com', clientId: 'c' }, 'example.com'),
      ).toThrow(HTTPS_MESSAGE);
    },
  );

  it('refuses a changed http issuer when the option is absent', async () => {
    const { writer } = await makeWriter();

    expect(() => writer.planUpdate(row(), { issuer: 'http://idp.example.com', clientId: 'c' }, 'example.com')).toThrow(
      HTTPS_MESSAGE,
    );
  });

  it('accepts an http issuer when the option is on', async () => {
    const { writer } = await makeWriter({ allowHttpIssuer: true });

    const config = await writer.buildNewConfig(newConfigInput);

    expect(isEncryptedSsoClientSecret(config.clientSecret)).toBe(true);
    expect(
      writer.planUpdate(row(), { issuer: 'http://idp.example.com', clientId: 'c' }, 'example.com').issuerChanged,
    ).toBe(true);
  });

  it('tells an encrypted stored secret from a plain one', async () => {
    const { writer } = await makeWriter();

    expect(writer.hasEncryptedSecret(row())).toBe(true);
    expect(writer.hasEncryptedSecret({ oidcConfig: JSON.stringify({ clientId: 'c', clientSecret: 's' }) })).toBe(false);
    expect(writer.hasEncryptedSecret({ oidcConfig: null })).toBe(false);
  });

  it('tells a stored secret that another pepper encrypted from one that it can read', async () => {
    const { writer, logger } = await makeWriter();
    const config = (clientSecret: string) => JSON.stringify({ clientId: 'c', clientSecret });

    expect(writer.hasReadableSecret(row())).toBe(true);
    expect(writer.hasReadableSecret(row({ oidcConfig: config('s') }))).toBe(true);
    expect(writer.hasReadableSecret(row({ oidcConfig: null }))).toBe(true);
    expect(logger.warn).not.toHaveBeenCalled();

    expect(writer.hasReadableSecret(row({ oidcConfig: config(encryptSsoClientSecret(OTHER_PEPPER, 's')) }))).toBe(false);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn.mock.calls[0][0]).toContain(`org-${ORG_ID}`);
  });

  it('throws on a stored config that is not JSON and does not report it as an unreadable secret', async () => {
    const { writer } = await makeWriter();

    expect(() => writer.hasReadableSecret(row({ oidcConfig: '{' }))).toThrow(SyntaxError);
    expect(() => writer.hasReadableSecret(row({ oidcConfig: '{"clientId":"c"}' }))).toThrow('clientSecret');
  });
});

describe('OrganizationSsoProviderWriter session validity bound', () => {
  const NOW = new Date('2026-06-01T12:00:00.000Z');

  afterEach(() => {
    vi.useRealTimers();
  });

  function makeWriterOverGuardedWrites() {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const guardedWrite = (read: SsoProvider, data: SsoProviderWrite) => Promise.resolve({ ...read, ...data });
    const repository = {
      create: vi.fn(),
      update: vi.fn(),
      updateIfUnchanged: vi.fn(guardedWrite),
      updateAndUnlinkAccountsIfUnchanged: vi.fn(guardedWrite),
    };
    const writer = new OrganizationSsoProviderWriter(repository, discover, { warn: vi.fn() }, PEPPER);
    return { writer, repository };
  }

  it('moves the bound to now in the write that changes the issuer and unlinks the accounts', async () => {
    const { writer, repository } = makeWriterOverGuardedWrites();
    const existing = row();
    const plan = writer.planUpdate(existing, { issuer: 'https://new-idp.example.com', clientId: 'c' }, 'example.com');

    const written = await writer.applyConfigChange(existing, plan, ORG_ID, { enabled: true, required: false });

    expect(repository.updateAndUnlinkAccountsIfUnchanged).toHaveBeenCalledExactlyOnceWith(
      existing,
      expect.objectContaining({ issuer: 'https://new-idp.example.com', sessionsValidFrom: NOW }),
    );
    expect(repository.updateIfUnchanged).not.toHaveBeenCalled();
    expect(written.sessionsValidFrom).toEqual(NOW);
  });

  it('keeps the bound in a write that changes the client secret and not the issuer', async () => {
    const { writer, repository } = makeWriterOverGuardedWrites();
    const existing = row();
    const plan = writer.planUpdate(
      existing,
      { issuer: existing.issuer, clientId: 'c', clientSecret: 'rotated-secret' },
      'example.com',
    );

    const written = await writer.applyConfigChange(existing, plan, ORG_ID, { enabled: true, required: false });

    expect(plan.configChanged).toBe(true);
    expect(repository.updateIfUnchanged).toHaveBeenCalledTimes(1);
    expect(repository.updateIfUnchanged.mock.calls[0][1]).not.toHaveProperty('sessionsValidFrom');
    expect(repository.updateAndUnlinkAccountsIfUnchanged).not.toHaveBeenCalled();
    expect(written.sessionsValidFrom).toEqual(existing.sessionsValidFrom);
  });
});

describe('reach of the http issuer option', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function runOperatorSeed(issuer: string) {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const prisma = makePrisma();
    const app = await Test.createTestingModule({
      providers: [
        OrganizationSsoRepository,
        { provide: PrismaClient, useValue: prisma },
        { provide: SsoRoleMappingsRepository, useValue: { findAllForProvider: vi.fn(), upsert: vi.fn() } },
        { provide: RbacService, useValue: { listOrganizationRoles: vi.fn().mockResolvedValue([]) } },
        { provide: 'SSO_OIDC_DISCOVERY', useValue: discover },
      ],
    }).compile();

    await seedOperatorSsoProvider(app, {
      BETTER_AUTH_SECRET: PEPPER,
      HYDRAOS_OPERATOR_ORG_ID: ORG_ID,
      HYDRAOS_BOOTSTRAP_SSO_ISSUER: issuer,
      HYDRAOS_BOOTSTRAP_SSO_CLIENT_ID: 'client-1',
      HYDRAOS_BOOTSTRAP_SSO_CLIENT_SECRET: 'secret-1',
      HYDRAOS_BOOTSTRAP_SSO_DOMAIN: 'example.com',
    });

    return { prisma, errors: logError.mock.calls.map(([line]) => String(line)) };
  }

  it('the operator seed creates a provider for an https issuer', async () => {
    const { prisma, errors } = await runOperatorSeed('https://idp.example.com');

    expect(errors).toEqual([]);
    expect(prisma.ssoProvider.create).toHaveBeenCalledTimes(1);
  });

  it('the operator seed refuses an http issuer and writes no provider', async () => {
    const { prisma, errors } = await runOperatorSeed(HTTP_ISSUER);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(HTTPS_MESSAGE);
    expect(prisma.ssoProvider.create).not.toHaveBeenCalled();
    expect(prisma.ssoProvider.update).not.toHaveBeenCalled();
    expect(prisma.ssoProvider.updateMany).not.toHaveBeenCalled();
  });

  it('is no field of the row write type or of the request body', () => {
    expectTypeOf<SsoProviderWrite>().not.toHaveProperty('allowHttpIssuer');
    expectTypeOf<UpsertOrganizationSsoProviderRequest>().not.toHaveProperty('allowHttpIssuer');

    const body = UpsertOrganizationSsoProviderRequestSchema.parse({
      issuer: HTTP_ISSUER,
      domain: 'example.com',
      clientId: 'client-1',
      clientSecret: 'secret-1',
      allowHttpIssuer: true,
    });

    expect(body).not.toHaveProperty('allowHttpIssuer');
  });
});

describe('OrganizationSsoProviderWriter roles claim forwarding', () => {
  const config = (mapping?: Record<string, unknown>) =>
    JSON.stringify({ clientId: 'c', clientSecret: encryptSsoClientSecret(PEPPER, 's'), ...(mapping ? { mapping } : {}) });
  const unchangedInput = { issuer: 'https://idp.example.com', clientId: 'c' };
  const withRolesClaim = (overrides: Partial<SsoProvider> = {}) => row({ rolesClaimName: 'roles', ...overrides });

  it.each([
    ['has no mapping', config()],
    ['has a mapping with no extra fields', config({ id: 'sub' })],
    ['forwards another claim', config({ extraFields: { groups: 'groups' } })],
  ])('plans a config change for a provider with demotion on when the stored config %s', async (_label, oidcConfig) => {
    const { writer } = await makeWriter();
    const existing = withRolesClaim({ demoteOnMissingClaim: true, oidcConfig });

    const plan = writer.planUpdate(existing, unchangedInput, 'example.com');

    expect(plan).toMatchObject({ configChanged: true, issuerChanged: false, domainChanged: false });
  });

  it('plans a config change when the save turns demotion on over a stored config that does not forward the claim', async () => {
    const { writer } = await makeWriter();
    const input = { ...unchangedInput, demoteOnMissingClaim: true };

    expect(writer.planUpdate(withRolesClaim({ oidcConfig: config() }), input, 'example.com').configChanged).toBe(true);
  });

  it('plans no config change when demotion stays off over a stored config that does not forward the claim', async () => {
    const { writer } = await makeWriter();

    expect(
      writer.planUpdate(withRolesClaim({ oidcConfig: config() }), unchangedInput, 'example.com').configChanged,
    ).toBe(false);
  });

  it('plans no config change when the save turns demotion off over a stored config that does not forward the claim', async () => {
    const { writer } = await makeWriter();
    const existing = withRolesClaim({ demoteOnMissingClaim: true, oidcConfig: config() });
    const input = { ...unchangedInput, demoteOnMissingClaim: false };

    expect(writer.planUpdate(existing, input, 'example.com').configChanged).toBe(false);
  });

  it('plans no config change for a provider with demotion on when the stored config forwards the roles claim', async () => {
    const { writer } = await makeWriter();
    const existing = withRolesClaim({
      demoteOnMissingClaim: true,
      oidcConfig: config({ extraFields: { roles: 'roles' } }),
    });

    expect(writer.planUpdate(existing, unchangedInput, 'example.com').configChanged).toBe(false);
  });

  async function writeOf(
    existing: SsoProvider,
    input: { issuer: string; clientId: string; demoteOnMissingClaim?: boolean },
  ) {
    const updateIfUnchanged = vi.fn((read: SsoProvider, data: SsoProviderWrite) =>
      Promise.resolve({ ...read, ...data }),
    );
    const repository = {
      create: vi.fn(),
      update: vi.fn(),
      updateIfUnchanged,
      updateAndUnlinkAccountsIfUnchanged: vi.fn(),
    };
    const writer = new OrganizationSsoProviderWriter(repository, discover, { warn: vi.fn() }, PEPPER);

    const plan = writer.planUpdate(existing, input, 'example.com');
    await writer.applyConfigChange(existing, plan, ORG_ID, { enabled: true, required: false });

    return updateIfUnchanged.mock.calls[0][1];
  }

  it('writes the demotion value that the plan read with the config that forwards the claim', async () => {
    const write = await writeOf(withRolesClaim({ oidcConfig: config() }), {
      ...unchangedInput,
      demoteOnMissingClaim: true,
    });

    expect(write.demoteOnMissingClaim).toBe(true);
    expect(storedConfigForwardsClaim(write.oidcConfig ?? null, 'roles')).toBe(true);
  });

  it('writes the stored demotion value when the plan input names none', async () => {
    const existing = withRolesClaim({ demoteOnMissingClaim: true, oidcConfig: config() });

    const write = await writeOf(existing, unchangedInput);

    expect(write.demoteOnMissingClaim).toBe(true);
  });
});
