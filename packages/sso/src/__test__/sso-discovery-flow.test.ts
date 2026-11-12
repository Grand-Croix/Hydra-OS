import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSsoOidcDiscovery } from '../sso-discovery';

const discoveryDocFor = (issuer: string) => ({
  issuer,
  authorization_endpoint: `${issuer}/authorize`,
  token_endpoint: `${issuer}/token`,
  jwks_uri: `${issuer}/jwks`,
  userinfo_endpoint: `${issuer}/userinfo`,
  token_endpoint_auth_methods_supported: ['client_secret_basic'],
});

const stubFetch = (doc: unknown) => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify(doc), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createSsoOidcDiscovery through real plugin discovery', () => {
  it('hydrates endpoints for a public issuer absent from trustedOrigins', async () => {
    stubFetch(discoveryDocFor('https://idp.example.com'));
    const discover = createSsoOidcDiscovery({ trustedOrigins: ['https://hub.example.com'] });
    await expect(discover('https://idp.example.com')).resolves.toMatchObject({
      issuer: 'https://idp.example.com',
      discoveryEndpoint: 'https://idp.example.com/.well-known/openid-configuration',
      authorizationEndpoint: 'https://idp.example.com/authorize',
      tokenEndpoint: 'https://idp.example.com/token',
      jwksEndpoint: 'https://idp.example.com/jwks',
      userInfoEndpoint: 'https://idp.example.com/userinfo',
      tokenEndpointAuthentication: 'client_secret_basic',
    });
  });

  it('rejects a loopback issuer without fetching when not allowlisted', async () => {
    const fetchMock = stubFetch(discoveryDocFor('http://127.0.0.1:9000'));
    const discover = createSsoOidcDiscovery();
    await expect(discover('http://127.0.0.1:9000')).rejects.toThrow(/not trusted/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a discovery document whose token endpoint points at a metadata address', async () => {
    stubFetch({ ...discoveryDocFor('https://idp.example.com'), token_endpoint: 'http://169.254.169.254/token' });
    const discover = createSsoOidcDiscovery();
    await expect(discover('https://idp.example.com')).rejects.toThrow(/not trusted/);
  });
});
