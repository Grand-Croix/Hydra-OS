import { createPrismaClient } from '@repo/database';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSsoProvisionUserAdapter,
  SSO_PROVISIONING_FAILED_CODE,
  SSO_PROVISIONING_FAILED_MESSAGE,
} from '../sso-account-gate';

const buildPrisma = (findUnique = vi.fn().mockResolvedValue(null)) => {
  const prismaClient = createPrismaClient({ connectionString: 'postgresql://test:test@127.0.0.1:5432/test' });
  Object.defineProperty(prismaClient, 'ssoProvider', { value: { findUnique } });
  return { prismaClient, findUnique };
};

const PROVISION_DATA = {
  user: { id: 'user-1', email: 'new.user@example.com' },
  provider: { providerId: 'sso-org-1', organizationId: 'org-1', domain: 'example.com' },
  userInfo: {},
};

const failingProvisionUser = () =>
  vi.fn(async () => {
    throw new Error('db down');
  });

describe('createSsoProvisionUserAdapter', () => {
  it('passes the raw IdP claims through as `claims`', async () => {
    const ssoProvisionUser = vi.fn(async () => {});
    const adapter = createSsoProvisionUserAdapter(buildPrisma().prismaClient, ssoProvisionUser);

    await adapter({
      user: { id: 'user-1', email: 'new.user@example.com' },
      provider: { providerId: 'sso-org-1', organizationId: 'org-1', domain: 'example.com' },
      userInfo: { sub: 'idp-subject', roles: ['Admin'], email: 'new.user@example.com' },
    });

    expect(ssoProvisionUser).toHaveBeenCalledWith({
      userId: 'user-1',
      email: 'new.user@example.com',
      providerId: 'sso-org-1',
      organizationId: 'org-1',
      domain: 'example.com',
      claims: { sub: 'idp-subject', roles: ['Admin'], email: 'new.user@example.com' },
    });
  });

  it('passes an empty claims object through when userInfo has no extra fields', async () => {
    const ssoProvisionUser = vi.fn(async () => {});
    const adapter = createSsoProvisionUserAdapter(buildPrisma().prismaClient, ssoProvisionUser);

    await adapter({
      user: { id: 'user-1', email: 'new.user@example.com' },
      provider: { providerId: 'sso-org-1', organizationId: 'org-1', domain: 'example.com' },
      userInfo: {},
    });

    expect(ssoProvisionUser).toHaveBeenCalledWith(expect.objectContaining({ claims: {} }));
  });

  it('is a no-op without a configured callback, and never throws on malformed data', async () => {
    const adapter = createSsoProvisionUserAdapter(buildPrisma().prismaClient, undefined);
    await expect(adapter({ not: 'valid' })).resolves.toBeUndefined();
  });

  it('skips provisioning (without throwing) when the provider has no organization', async () => {
    const ssoProvisionUser = vi.fn(async () => {});
    const adapter = createSsoProvisionUserAdapter(buildPrisma().prismaClient, ssoProvisionUser);

    await adapter({
      user: { id: 'user-1', email: 'new.user@example.com' },
      provider: { providerId: 'shared-provider', organizationId: null, domain: 'example.com' },
      userInfo: {},
    });

    expect(ssoProvisionUser).not.toHaveBeenCalled();
  });

  it('logs and swallows an error thrown by the provisioning callback, never failing sign-in', async () => {
    const error = console.error;
    console.error = vi.fn();
    try {
      const ssoProvisionUser = vi.fn(async () => {
        throw new Error('db down');
      });
      const adapter = createSsoProvisionUserAdapter(buildPrisma().prismaClient, ssoProvisionUser);

      await expect(
        adapter({
          user: { id: 'user-1', email: 'new.user@example.com' },
          provider: { providerId: 'sso-org-1', organizationId: 'org-1', domain: 'example.com' },
          userInfo: {},
        }),
      ).resolves.toBeUndefined();
    } finally {
      console.error = error;
    }
  });

  describe('when the provisioning callback throws', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('throws FORBIDDEN with SSO_PROVISIONING_FAILED when provisioning fails for a strict provider', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { prismaClient, findUnique } = buildPrisma(vi.fn().mockResolvedValue({ strict: true }));
      const adapter = createSsoProvisionUserAdapter(prismaClient, failingProvisionUser());

      await expect(adapter(PROVISION_DATA)).rejects.toMatchObject({
        status: 'FORBIDDEN',
        body: { code: SSO_PROVISIONING_FAILED_CODE, message: SSO_PROVISIONING_FAILED_MESSAGE },
      });
      expect(findUnique).toHaveBeenCalledExactlyOnceWith({
        where: { providerId: 'sso-org-1' },
        select: { strict: true },
      });
      expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
        '[sso-provisioning] provisioning failed; sign-in refused for a strict provider provider=sso-org-1 user=user-1 org=org-1',
        expect.any(Error),
      );
    });

    it('logs and returns when provisioning fails for a provider that is not strict', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { prismaClient } = buildPrisma(vi.fn().mockResolvedValue({ strict: false }));
      const adapter = createSsoProvisionUserAdapter(prismaClient, failingProvisionUser());

      await expect(adapter(PROVISION_DATA)).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
        '[sso-provisioning] provisioning failed; sign-in continues provider=sso-org-1 user=user-1 org=org-1',
        expect.any(Error),
      );
    });

    it('refuses the sign-in when the read of the provider mode fails', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { prismaClient } = buildPrisma(vi.fn().mockRejectedValue(new Error('connection lost')));
      const adapter = createSsoProvisionUserAdapter(prismaClient, failingProvisionUser());

      await expect(adapter(PROVISION_DATA)).rejects.toMatchObject({
        status: 'FORBIDDEN',
        body: { code: SSO_PROVISIONING_FAILED_CODE, message: SSO_PROVISIONING_FAILED_MESSAGE },
      });
      expect(errorSpy).toHaveBeenCalledWith(
        '[sso-provisioning] could not read the mode of provider=sso-org-1; treated as strict',
        expect.any(Error),
      );
    });
  });

  it('makes no provider read when provisioning succeeds', async () => {
    const { prismaClient, findUnique } = buildPrisma();
    const adapter = createSsoProvisionUserAdapter(
      prismaClient,
      vi.fn(async () => {}),
    );

    await adapter(PROVISION_DATA);

    expect(findUnique).not.toHaveBeenCalled();
  });
});
