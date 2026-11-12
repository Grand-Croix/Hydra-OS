import { describe, expect, it, vi } from 'vitest';
import { createSsoProvisionUserAdapter } from '../sso-account-gate';

describe('createSsoProvisionUserAdapter', () => {
  it('passes the raw IdP claims through as `claims`', async () => {
    const ssoProvisionUser = vi.fn(async () => {});
    const adapter = createSsoProvisionUserAdapter(ssoProvisionUser);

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
    const adapter = createSsoProvisionUserAdapter(ssoProvisionUser);

    await adapter({
      user: { id: 'user-1', email: 'new.user@example.com' },
      provider: { providerId: 'sso-org-1', organizationId: 'org-1', domain: 'example.com' },
      userInfo: {},
    });

    expect(ssoProvisionUser).toHaveBeenCalledWith(expect.objectContaining({ claims: {} }));
  });

  it('is a no-op without a configured callback, and never throws on malformed data', async () => {
    const adapter = createSsoProvisionUserAdapter(undefined);
    await expect(adapter({ not: 'valid' })).resolves.toBeUndefined();
  });

  it('skips provisioning (without throwing) when the provider has no organization', async () => {
    const ssoProvisionUser = vi.fn(async () => {});
    const adapter = createSsoProvisionUserAdapter(ssoProvisionUser);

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
      const adapter = createSsoProvisionUserAdapter(ssoProvisionUser);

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
});
