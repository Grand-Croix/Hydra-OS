import { DiscoveryError } from '@better-auth/sso';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OIDC_SCOPES,
  describeSsoDiscoveryError,
  ENTRA_MULTI_TENANT_ISSUER_MESSAGE,
  isUnsubstitutedEntraMultiTenantIssuer,
} from '../sso-oidc-compat';

describe('DEFAULT_OIDC_SCOPES', () => {
  it('excludes offline_access, which Google and Cognito both reject at the authorization redirect', () => {
    expect(DEFAULT_OIDC_SCOPES).toEqual(['openid', 'email', 'profile']);
    expect(DEFAULT_OIDC_SCOPES).not.toContain('offline_access');
  });
});

describe('isUnsubstitutedEntraMultiTenantIssuer', () => {
  it('flags the common multi-tenant endpoint', () => {
    expect(isUnsubstitutedEntraMultiTenantIssuer('https://login.microsoftonline.com/common/v2.0')).toBe(true);
  });

  it('flags the organizations multi-tenant endpoint', () => {
    expect(isUnsubstitutedEntraMultiTenantIssuer('https://login.microsoftonline.com/organizations/v2.0')).toBe(true);
  });

  it('is case-insensitive on host and path segment', () => {
    expect(isUnsubstitutedEntraMultiTenantIssuer('https://LOGIN.MICROSOFTONLINE.COM/Common/v2.0')).toBe(true);
  });

  it('does not flag a tenant-specific issuer', () => {
    expect(
      isUnsubstitutedEntraMultiTenantIssuer('https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0'),
    ).toBe(false);
  });

  it('does not flag an unrelated issuer, including one that happens to contain "common"', () => {
    expect(isUnsubstitutedEntraMultiTenantIssuer('https://idp.example.com/common/realm')).toBe(false);
    expect(isUnsubstitutedEntraMultiTenantIssuer('https://idp.example.com')).toBe(false);
  });

  it('does not throw on an unparseable issuer', () => {
    expect(isUnsubstitutedEntraMultiTenantIssuer('not-a-url')).toBe(false);
  });
});

describe('ENTRA_MULTI_TENANT_ISSUER_MESSAGE', () => {
  it('names the tenant-specific issuer shape as the fix', () => {
    expect(ENTRA_MULTI_TENANT_ISSUER_MESSAGE).toContain('login.microsoftonline.com/<tenant-id>/v2.0');
  });
});

describe('describeSsoDiscoveryError', () => {
  it('returns null for a plain error', () => {
    expect(describeSsoDiscoveryError(new Error('getaddrinfo ENOTFOUND idp'))).toBeNull();
  });

  it('returns null for a DiscoveryError code it does not curate a message for', () => {
    expect(describeSsoDiscoveryError(new DiscoveryError('discovery_timeout', 'timed out'))).toBeNull();
  });

  it('maps issuer_mismatch to the Keycloak-flavored reverse-proxy hint', () => {
    const message = describeSsoDiscoveryError(new DiscoveryError('issuer_mismatch', 'issuer mismatch: internal detail'));
    expect(message).toContain('reverse-proxy hostname mismatch');
    expect(message).toContain('KC_HOSTNAME');
    expect(message).not.toContain('internal detail');
  });

  it('maps discovery_incomplete to a missing-endpoints message', () => {
    expect(describeSsoDiscoveryError(new DiscoveryError('discovery_incomplete', 'missing jwks_uri'))).toContain(
      'missing required fields',
    );
  });

  it('maps discovery_invalid_url without leaking the invalid value', () => {
    const message = describeSsoDiscoveryError(
      new DiscoveryError('discovery_invalid_url', 'invalid endpoint: ftp://internal.example'),
    );
    expect(message).not.toContain('internal.example');
    expect(message).toContain('invalid');
  });

  it('maps discovery_private_host without leaking the resolved address', () => {
    const message = describeSsoDiscoveryError(
      new DiscoveryError('discovery_private_host', 'resolved to 10.0.0.5, a private address'),
    );
    expect(message).not.toContain('10.0.0.5');
    expect(message).toContain('not publicly routable');
  });
});
