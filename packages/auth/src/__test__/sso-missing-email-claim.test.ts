import { afterEach, describe, expect, it, vi } from 'vitest';
import { attemptSsoSignIn, PROVIDER_ID } from './sso-fake-database';

describe('sso callback missing user info (e.g. Entra tenant without the email Optional Claim)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('redirects with missing_user_info and logs a warning naming the provider, without leaking claims', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { callback, tables } = await attemptSsoSignIn({
      sub: 'idp-subject-1',
      name: 'No Email Claim',
      // Deliberately no `email` claim: Entra omits it for managed users unless the tenant
      // admin has added it as an Optional Claim on the app registration.
    });

    expect(callback?.headers.get('location')).toContain('error_description=missing_user_info');
    expect(tables['user']).toHaveLength(0);

    const entraWarning = warn.mock.calls.map(([message]) => String(message)).find((message) => message.includes(PROVIDER_ID));
    expect(entraWarning).toBeDefined();
    expect(entraWarning).toContain('Entra');
    expect(entraWarning).toContain('Optional Claim');
    expect(entraWarning).not.toContain('idp-subject-1');
  });

  it('does not warn about missing user info on a successful callback that carries an email claim', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { callback } = await attemptSsoSignIn({
      sub: 'idp-subject-2',
      email: 'ada@acme.test',
      email_verified: true,
      name: 'Ada Allowed',
    });

    expect(callback?.status).toBe(302);
    expect(callback?.headers.get('location')).not.toContain('error');
    expect(warn.mock.calls.some(([message]) => String(message).includes(PROVIDER_ID))).toBe(false);
  });

  // The shared route every real IdP redirect actually uses; ctx.params.providerId is always undefined there.
  it('names the provider correctly on the shared callback route, where ctx.params.providerId is always undefined', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { callback } = await attemptSsoSignIn(
      {
        sub: 'idp-subject-3',
        name: 'No Email Claim Shared Route',
      },
      { sharedCallback: true },
    );

    expect(callback?.headers.get('location')).toContain('error_description=missing_user_info');

    const sharedRouteWarning = warn.mock.calls.map(([message]) => String(message)).find((message) => message.includes(PROVIDER_ID));
    expect(sharedRouteWarning).toBeDefined();
    expect(sharedRouteWarning).not.toContain('unknown');
  });
});
