import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { SsoLockGateInfo } from 'src/organizations/sso/organization-sso.repository';
import { assertRoleNotLocked, isRoleLockedByIdp, ROLE_LOCKED_BY_IDP_MESSAGE } from '../sso-role-lock';

const EMAIL = 'person@acme.com';

function provider(overrides: Partial<SsoLockGateInfo> = {}): SsoLockGateInfo {
  return {
    domain: 'acme.com',
    exactDomain: false,
    enabled: true,
    rolesClaimName: 'roles',
    roleMappingCount: 1,
    ...overrides,
  };
}

describe('isRoleLockedByIdp', () => {
  it('returns false when no SSO provider is configured for the organization', () => {
    expect(isRoleLockedByIdp(EMAIL, null)).toBe(false);
  });

  // All 2^3 combinations of (domain match, enabled, role-mapping configured). Only the
  // all-three-true row locks the role; every other row leaves it manually editable.
  it.each([
    // [label, domainMatches, enabled, roleMappingConfigured, expectedLocked]
    ['domain match + enabled + mapping configured', true, true, true, true],
    ['domain match + enabled + mapping NOT configured', true, true, false, false],
    ['domain match + disabled + mapping configured', true, false, true, false],
    ['domain match + disabled + mapping NOT configured', true, false, false, false],
    ['domain mismatch + enabled + mapping configured', false, true, true, false],
    ['domain mismatch + enabled + mapping NOT configured', false, true, false, false],
    ['domain mismatch + disabled + mapping configured', false, false, true, false],
    ['domain mismatch + disabled + mapping NOT configured', false, false, false, false],
  ] as const)('%s -> locked=%s', (_label, domainMatch, enabled, mappingConfigured, expectedLocked) => {
    const row = provider({
      domain: domainMatch ? 'acme.com' : 'other-example.com',
      enabled,
      rolesClaimName: mappingConfigured ? 'roles' : null,
      roleMappingCount: mappingConfigured ? 1 : 0,
    });

    expect(isRoleLockedByIdp(EMAIL, row)).toBe(expectedLocked);
  });

  it('is not locked when a claim name is set but no mapping rows exist yet', () => {
    const row = provider({ rolesClaimName: 'roles', roleMappingCount: 0 });
    expect(isRoleLockedByIdp(EMAIL, row)).toBe(false);
  });

  it('is not locked when mapping rows exist but no claim name is configured', () => {
    const row = provider({ rolesClaimName: null, roleMappingCount: 3 });
    expect(isRoleLockedByIdp(EMAIL, row)).toBe(false);
  });

  it('matches a subdomain of the provider domain', () => {
    const row = provider({ domain: 'acme.com' });
    expect(isRoleLockedByIdp('person@eu.acme.com', row)).toBe(true);
  });

  it('does not lock a member on a subdomain when the provider is exact', () => {
    const row = provider({ domain: 'acme.com', exactDomain: true });
    expect(isRoleLockedByIdp('person@eu.acme.com', row)).toBe(false);
    expect(isRoleLockedByIdp(EMAIL, row)).toBe(true);
  });

  it('is case-insensitive and tolerates surrounding whitespace on the email', () => {
    const row = provider({ domain: 'acme.com' });
    expect(isRoleLockedByIdp('  Person@ACME.COM  ', row)).toBe(true);
  });

  it('is not locked when the email has no domain', () => {
    const row = provider();
    expect(isRoleLockedByIdp('not-an-email', row)).toBe(false);
  });
});

describe('assertRoleNotLocked', () => {
  it('throws the shared BadRequestException when the role is locked by IdP mapping', () => {
    const row = provider();
    expect(() => assertRoleNotLocked(EMAIL, row)).toThrow(BadRequestException);
    expect(() => assertRoleNotLocked(EMAIL, row)).toThrow(ROLE_LOCKED_BY_IDP_MESSAGE);
  });

  it('does not throw when the role is not locked (no provider)', () => {
    expect(() => assertRoleNotLocked(EMAIL, null)).not.toThrow();
  });

  it('does not throw when the role is not locked (mapping not configured)', () => {
    const row = provider({ rolesClaimName: null, roleMappingCount: 0 });
    expect(() => assertRoleNotLocked(EMAIL, row)).not.toThrow();
  });
});
