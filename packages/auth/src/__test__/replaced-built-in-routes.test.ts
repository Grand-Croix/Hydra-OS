// Proves: the library itself answers 404 for each built-in route that the hub replaces, whatever the path form.
// Setup: the real better-auth handler over an in-memory fake Prisma client.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAuthClient, REPLACED_SSO_MANAGEMENT_PATHS } from '../index';
import { httpEndpointPaths } from '../replaced-built-in-routes';
import { SSO_PROVIDER_CALLBACK_PATHS } from '../session-provenance';
import { buildDatabase, ORIGIN, type Tables } from './sso-fake-database';

const AUTH = `${ORIGIN}/api/v1/auth`;

function setup() {
  const tables: Tables = { user: [], account: [], session: [], verification: [], member: [], ssoProvider: [] };
  return createAuthClient({ prismaClient: buildDatabase(tables), relaxBreachCheck: true, relaxRateLimit: true });
}

function httpPaths(api: Record<string, { path?: unknown }>, prefix: string): string[] {
  return Object.values(api)
    .map((endpoint) => endpoint.path)
    .filter((path): path is string => typeof path === 'string' && path.startsWith(prefix));
}

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_SECRET', 'x'.repeat(40));
  vi.stubEnv('BETTER_AUTH_URL', ORIGIN);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the built-in routes that the hub replaces', () => {
  it.each(['/organization/', '/api-key/'])('disables every endpoint under %s', (prefix) => {
    const auth = setup();

    const paths = httpPaths(auth.api, prefix);

    expect(paths.length).toBeGreaterThan(0);
    expect(auth.options.disabledPaths).toEqual(expect.arrayContaining(paths));
  });

  it('disables every sso management route and no sso protocol route', () => {
    const auth = setup();

    expect(auth.options.disabledPaths).toEqual(expect.arrayContaining([...REPLACED_SSO_MANAGEMENT_PATHS]));
    expect(auth.options.disabledPaths).not.toContain('/sign-in/sso');
    expect(auth.options.disabledPaths?.filter((path) => path.includes('callback') || path.includes('saml2'))).toEqual(
      [],
    );
  });

  it.each([
    ['GET', '/sso/providers'],
    ['POST', '/sso/register'],
    ['GET', '/sso/get-provider'],
    ['POST', '/sso/update-provider'],
    ['POST', '/sso/delete-provider'],
    ['GET', '/organization/list'],
    ['GET', '/api-key/list'],
    ['GET', '/sso/x/../providers'],
    ['GET', '/sso/x/%2e%2e/providers'],
    ['GET', '/sso\\providers'],
    ['POST', '/x/../sso/register'],
    ['GET', '/x/../organization/list'],
    ['GET', '/api-key\\list'],
  ])('answers %s %s with 404', async (method, path) => {
    const auth = setup();

    const response = await auth.handler(new Request(`${AUTH}${path}`, { method, headers: { origin: ORIGIN } }));

    expect(response.status).toBe(404);
  });

  it('still runs each replaced route that the hub calls server-side', async () => {
    const auth = setup();
    const headers = new Headers();
    const provider = { providerId: 'org-1', issuer: 'https://idp.example.test', domain: 'acme.test' };

    await expect(auth.api.registerSSOProvider({ body: provider, headers })).rejects.toMatchObject({
      status: 'UNAUTHORIZED',
    });
    await expect(auth.api.createApiKey({ body: {} })).rejects.toMatchObject({ status: 'UNAUTHORIZED' });
    await expect(auth.api.updateApiKey({ body: { keyId: 'key-1' }, headers })).rejects.toMatchObject({
      status: 'UNAUTHORIZED',
    });
    await expect(auth.api.listApiKeys({ headers })).rejects.toMatchObject({ status: 'UNAUTHORIZED' });
  });

  it('still routes a route that the hub does not replace', async () => {
    const auth = setup();

    const response = await auth.handler(new Request(`${AUTH}/get-session`, { headers: { origin: ORIGIN } }));

    expect(response.status).toBe(200);
  });
});

describe('the routes that the sso plugin registers', () => {
  const SSO_PROTOCOL_PATHS: [string, string][] = [
    ['/sign-in/sso', 'starts a sign-in at the identity provider'],
    ['/sso/callback', 'the OIDC callback that every provider shares'],
    ['/sso/callback/:providerId', 'the OIDC callback of one provider'],
    ['/sso/saml2/sp/metadata', 'the SAML metadata of the service provider'],
    ['/sso/saml2/callback/:providerId', 'the SAML callback of one provider'],
    ['/sso/saml2/sp/acs/:providerId', 'the SAML assertion consumer service'],
    ['/sso/saml2/sp/slo/:providerId', 'the SAML single logout service'],
    ['/sso/saml2/logout/:providerId', 'starts a SAML logout'],
  ];

  function registeredSsoPaths(): string[] {
    const plugin = setup().options.plugins.find((candidate) => candidate.id === 'sso');
    if (!plugin || !('endpoints' in plugin)) throw new Error('the auth client has no sso plugin');
    return httpEndpointPaths(plugin);
  }

  it('registers no route outside the replaced list and the known protocol routes', () => {
    const unreplaced = registeredSsoPaths().filter((path) => !REPLACED_SSO_MANAGEMENT_PATHS.includes(path));

    expect(unreplaced.sort()).toEqual(SSO_PROTOCOL_PATHS.map(([path]) => path).sort());
  });

  it('registers each per-provider callback route that the session stamp reads', () => {
    expect(registeredSsoPaths()).toEqual(expect.arrayContaining([...SSO_PROVIDER_CALLBACK_PATHS]));
  });

  it.each(SSO_PROTOCOL_PATHS)('leaves %s open: %s', (path) => {
    expect(setup().options.disabledPaths).not.toContain(path);
  });
});
