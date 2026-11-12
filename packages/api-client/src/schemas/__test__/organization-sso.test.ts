import { describe, expect, it } from 'vitest';

import {
  CheckSsoDomainResponseSchema,
  OrganizationSsoProviderSchema,
  UpsertOrganizationSsoProviderRequestSchema,
  VerifySsoDomainResponseSchema,
} from '../organization-sso';

const baseUpsert = {
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  clientId: 'client-1',
  clientSecret: 'secret-1',
};

describe('UpsertOrganizationSsoProviderRequestSchema domain', () => {
  it.each(['example.com', 'corp.example.com', 'a.b.c.example.co.uk'])('accepts multi-label hostname %s', (domain) => {
    expect(UpsertOrganizationSsoProviderRequestSchema.safeParse({ ...baseUpsert, domain }).success).toBe(true);
  });

  it.each(['localhost', 'Example.com', 'example.com.', '-example.com', 'example-.com', 'exam ple.com'])(
    'rejects invalid hostname %s',
    (domain) => {
      expect(UpsertOrganizationSsoProviderRequestSchema.safeParse({ ...baseUpsert, domain }).success).toBe(false);
    },
  );

  it('rejects a domain longer than 253 characters', () => {
    const domain = `${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.example.com`;
    expect(domain.length).toBeGreaterThan(253);
    expect(UpsertOrganizationSsoProviderRequestSchema.safeParse({ ...baseUpsert, domain }).success).toBe(false);
  });
});

describe('UpsertOrganizationSsoProviderRequestSchema issuer', () => {
  it('accepts an https issuer', () => {
    expect(UpsertOrganizationSsoProviderRequestSchema.safeParse(baseUpsert).success).toBe(true);
  });

  it('accepts an http issuer at the schema level (HTTPS is enforced in OrganizationSsoService, where it can tell a changed issuer from a stored one)', () => {
    const result = UpsertOrganizationSsoProviderRequestSchema.safeParse({
      ...baseUpsert,
      issuer: 'http://idp.example.com',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a bare string without a scheme', () => {
    expect(
      UpsertOrganizationSsoProviderRequestSchema.safeParse({ ...baseUpsert, issuer: 'idp.example.com' }).success,
    ).toBe(false);
  });
});

describe('UpsertOrganizationSsoProviderRequestSchema clientSecret', () => {
  it('accepts an omitted clientSecret', () => {
    const { clientSecret: _clientSecret, ...withoutSecret } = baseUpsert;
    expect(UpsertOrganizationSsoProviderRequestSchema.safeParse(withoutSecret).success).toBe(true);
  });

  it('accepts an explicit clientSecret', () => {
    expect(UpsertOrganizationSsoProviderRequestSchema.safeParse(baseUpsert).success).toBe(true);
  });

  it('rejects an empty clientSecret', () => {
    expect(UpsertOrganizationSsoProviderRequestSchema.safeParse({ ...baseUpsert, clientSecret: '' }).success).toBe(
      false,
    );
  });
});

describe('CheckSsoDomainResponseSchema', () => {
  it.each([true, false])('round-trips ssoAvailable=%s', (ssoAvailable) => {
    const parsed = CheckSsoDomainResponseSchema.parse({ ssoAvailable });
    expect(parsed).toEqual({ ssoAvailable });
  });

  it('rejects a non-boolean ssoAvailable', () => {
    expect(CheckSsoDomainResponseSchema.safeParse({ ssoAvailable: 'yes' }).success).toBe(false);
  });
});

describe('OrganizationSsoProviderSchema', () => {
  it('coerces ISO date strings for createdAt and updatedAt', () => {
    const parsed = OrganizationSsoProviderSchema.parse({
      providerId: 'org-1',
      issuer: 'https://idp.example.com',
      domain: 'example.com',
      clientId: 'client-1',
      enabled: true,
      required: false,
      rolesClaimName: null,
      domainVerification: {
        status: 'verified',
        recordName: '_hydraos-sso.example.com',
        recordValue: 'hydraos-sso-verification=abc',
        verifiedAt: '2026-01-01T00:00:00.000Z',
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(parsed.createdAt).toBeInstanceOf(Date);
    expect(parsed.updatedAt).toBeInstanceOf(Date);
    expect(parsed.domainVerification.verifiedAt).toBeInstanceOf(Date);
  });

  it('rejects an unknown verification status', () => {
    const result = OrganizationSsoProviderSchema.shape.domainVerification.safeParse({
      status: 'trusted',
      recordName: 'n',
      recordValue: 'v',
      verifiedAt: null,
    });
    expect(result.success).toBe(false);
  });

  it('never carries a clientSecret field', () => {
    expect('clientSecret' in OrganizationSsoProviderSchema.shape).toBe(false);
  });
});

describe('VerifySsoDomainResponseSchema', () => {
  it.each(['verified', 'pending', 'failed'] as const)('accepts status %s', (status) => {
    const parsed = VerifySsoDomainResponseSchema.parse({
      status,
      recordName: '_hydraos-sso.example.com',
      recordValue: 'hydraos-sso-verification=abc',
      reason: status === 'verified' ? null : 'No TXT record found',
      verifiedAt: null,
    });
    expect(parsed.status).toBe(status);
  });

  it('rejects an unknown status', () => {
    expect(
      VerifySsoDomainResponseSchema.safeParse({
        status: 'maybe',
        recordName: 'n',
        recordValue: 'v',
        reason: null,
        verifiedAt: null,
      }).success,
    ).toBe(false);
  });
});
