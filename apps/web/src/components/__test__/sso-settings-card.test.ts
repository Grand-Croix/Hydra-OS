import { describe, expect, it } from 'vitest';

import {
  extractErrorMessage,
  formValuesFromProvider,
  ssoCallbackUrl,
  ssoSettingsFormSchema,
  toUpsertBody,
  type SsoSettingsFormValues,
} from '../sso-settings-card';

const validValues: SsoSettingsFormValues = {
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  clientId: 'hydraos-sso',
  clientSecret: 'super-secret',
  enabled: true,
  required: false,
  hasStoredSecret: false,
  rolesClaimName: '',
  exactDomain: false,
  defaultRoleId: '',
  strict: false,
  breakGlassUserId: '',
  demoteOnMissingClaim: false,
};

const providerSource = {
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  clientId: 'hydraos-sso',
  enabled: true,
  required: true,
  rolesClaimName: null,
  exactDomain: false,
  defaultRoleId: null,
  strict: false,
  breakGlassUserId: null,
  demoteOnMissingClaim: false,
};

describe('ssoSettingsFormSchema', () => {
  it('accepts a complete first-time configuration', () => {
    expect(ssoSettingsFormSchema.safeParse(validValues).success).toBe(true);
  });

  it('requires clientSecret when no secret is stored', () => {
    const result = ssoSettingsFormSchema.safeParse({ ...validValues, clientSecret: '  ' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['clientSecret']);
    }
  });

  it('allows a blank clientSecret when a secret is stored', () => {
    const result = ssoSettingsFormSchema.safeParse({ ...validValues, clientSecret: '', hasStoredSecret: true });
    expect(result.success).toBe(true);
  });

  it('trims and lowercases the domain', () => {
    const result = ssoSettingsFormSchema.parse({ ...validValues, domain: '  Example.COM ' });
    expect(result.domain).toBe('example.com');
  });

  it('rejects a domain that is not a hostname', () => {
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, domain: 'not a domain' }).success).toBe(false);
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, domain: 'nodot' }).success).toBe(false);
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, domain: 'under_score.com' }).success).toBe(false);
  });

  it('rejects a non-url issuer', () => {
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, issuer: 'idp.example.com' }).success).toBe(false);
  });

  it('accepts an http issuer at the form level (HTTPS is enforced server-side, which can tell a changed issuer from a stored one)', () => {
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, issuer: 'http://idp.example.com' }).success).toBe(true);
  });

  it('rejects a blank clientId', () => {
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, clientId: '  ' }).success).toBe(false);
  });

  it('rejects required without enabled', () => {
    const result = ssoSettingsFormSchema.safeParse({ ...validValues, enabled: false, required: true });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['required']);
    }
  });

  it('allows required with enabled', () => {
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, enabled: true, required: true }).success).toBe(true);
  });

  it('allows a blank rolesClaimName', () => {
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, rolesClaimName: '' }).success).toBe(true);
  });

  it('trims the rolesClaimName', () => {
    const result = ssoSettingsFormSchema.parse({ ...validValues, rolesClaimName: '  roles  ' });
    expect(result.rolesClaimName).toBe('roles');
  });

  it('accepts exactDomain and a blank defaultRoleId', () => {
    const result = ssoSettingsFormSchema.safeParse({ ...validValues, exactDomain: true, defaultRoleId: '' });
    expect(result.success).toBe(true);
    const { exactDomain: _exactDomain, ...withoutExactDomain } = validValues;
    expect(ssoSettingsFormSchema.safeParse(withoutExactDomain).success).toBe(false);
  });

  it('rejects strict without required', () => {
    const result = ssoSettingsFormSchema.safeParse({ ...validValues, strict: true, breakGlassUserId: 'user-9' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({ path: ['strict'], message: 'Require SSO to turn on strict mode' }),
      ]);
    }
  });

  it('rejects strict without a break-glass account', () => {
    const result = ssoSettingsFormSchema.safeParse({ ...validValues, required: true, strict: true });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({ path: ['breakGlassUserId'], message: 'Select a break-glass account' }),
      ]);
    }
  });

  it('rejects demotion without a roles claim name', () => {
    const result = ssoSettingsFormSchema.safeParse({ ...validValues, demoteOnMissingClaim: true });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({
          path: ['demoteOnMissingClaim'],
          message: 'Set a roles claim name to turn on demotion',
        }),
      ]);
    }
  });

  it('rejects demotion without a default role', () => {
    const result = ssoSettingsFormSchema.safeParse({
      ...validValues,
      rolesClaimName: 'roles',
      demoteOnMissingClaim: true,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({
          path: ['demoteOnMissingClaim'],
          message: 'Select a default role to turn on demotion',
        }),
      ]);
    }
  });

  it('accepts strict with required and a break-glass account, and demotion with a roles claim name and a default role', () => {
    const result = ssoSettingsFormSchema.safeParse({
      ...validValues,
      required: true,
      rolesClaimName: 'roles',
      defaultRoleId: 'role-admin',
      strict: true,
      breakGlassUserId: 'user-9',
      demoteOnMissingClaim: true,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a rolesClaimName over 256 characters', () => {
    expect(ssoSettingsFormSchema.safeParse({ ...validValues, rolesClaimName: 'x'.repeat(257) }).success).toBe(false);
  });
});

describe('toUpsertBody', () => {
  it('omits the clientSecret key entirely when blank', () => {
    const body = toUpsertBody({ ...validValues, clientSecret: '', hasStoredSecret: true });
    expect('clientSecret' in body).toBe(false);
  });

  it('omits the clientSecret key when whitespace-only', () => {
    const body = toUpsertBody({ ...validValues, clientSecret: '   ', hasStoredSecret: true });
    expect('clientSecret' in body).toBe(false);
  });

  it('includes the trimmed clientSecret when provided', () => {
    const body = toUpsertBody({ ...validValues, clientSecret: ' super-secret ' });
    expect(body.clientSecret).toBe('super-secret');
  });

  it('passes through issuer, domain, clientId, enabled, and required', () => {
    const body = toUpsertBody({ ...validValues, enabled: true, required: true });
    expect(body).toEqual({
      issuer: 'https://idp.example.com',
      domain: 'example.com',
      clientId: 'hydraos-sso',
      clientSecret: 'super-secret',
      enabled: true,
      required: true,
      rolesClaimName: null,
      exactDomain: false,
      defaultRoleId: null,
      strict: false,
      breakGlassUserId: null,
      demoteOnMissingClaim: false,
    });
  });

  it('sends strict, the break-glass id and demotion', () => {
    const body = toUpsertBody({
      ...validValues,
      required: true,
      rolesClaimName: 'roles',
      strict: true,
      breakGlassUserId: 'user-9',
      demoteOnMissingClaim: true,
    });
    expect(body).toMatchObject({ strict: true, breakGlassUserId: 'user-9', demoteOnMissingClaim: true });
  });

  it('sends breakGlassUserId as null when blank', () => {
    expect(toUpsertBody({ ...validValues, breakGlassUserId: '' }).breakGlassUserId).toBeNull();
  });

  it('toUpsertBody passes exactDomain through', () => {
    expect(toUpsertBody({ ...validValues, exactDomain: true }).exactDomain).toBe(true);
    expect(toUpsertBody({ ...validValues, exactDomain: false }).exactDomain).toBe(false);
  });

  it('toUpsertBody sends defaultRoleId as null when blank', () => {
    expect(toUpsertBody({ ...validValues, defaultRoleId: '' }).defaultRoleId).toBeNull();
  });

  it('toUpsertBody sends the selected defaultRoleId', () => {
    expect(toUpsertBody({ ...validValues, defaultRoleId: 'role-1' }).defaultRoleId).toBe('role-1');
  });

  it('sends rolesClaimName as null when blank', () => {
    const body = toUpsertBody({ ...validValues, rolesClaimName: '' });
    expect(body.rolesClaimName).toBeNull();
  });

  it('sends the trimmed rolesClaimName when set', () => {
    const body = toUpsertBody({ ...validValues, rolesClaimName: '  roles  ' });
    expect(body.rolesClaimName).toBe('roles');
  });
});

describe('formValuesFromProvider', () => {
  it('never pre-fills the clientSecret and marks the secret as stored', () => {
    const values = formValuesFromProvider(providerSource);
    expect(values.clientSecret).toBe('');
    expect(values.hasStoredSecret).toBe(true);
    expect(values.required).toBe(true);
    expect(values.rolesClaimName).toBe('');
  });

  it('carries through a configured rolesClaimName', () => {
    const values = formValuesFromProvider({ ...providerSource, rolesClaimName: 'roles' });
    expect(values.rolesClaimName).toBe('roles');
  });

  it('formValuesFromProvider carries exactDomain and maps a null defaultRoleId to a blank value', () => {
    const source = { ...providerSource, required: false };
    expect(formValuesFromProvider({ ...source, exactDomain: true, defaultRoleId: null })).toMatchObject({
      exactDomain: true,
      defaultRoleId: '',
    });
    expect(formValuesFromProvider({ ...source, exactDomain: false, defaultRoleId: 'role-1' })).toMatchObject({
      exactDomain: false,
      defaultRoleId: 'role-1',
    });
  });

  it('reads the three values from the provider', () => {
    expect(formValuesFromProvider(providerSource)).toMatchObject({
      strict: false,
      breakGlassUserId: '',
      demoteOnMissingClaim: false,
    });
    expect(
      formValuesFromProvider({
        ...providerSource,
        strict: true,
        breakGlassUserId: 'user-9',
        demoteOnMissingClaim: true,
      }),
    ).toMatchObject({ strict: true, breakGlassUserId: 'user-9', demoteOnMissingClaim: true });
  });
});

describe('extractErrorMessage', () => {
  it('returns the response body message when present', () => {
    const error = { status: 409, body: { statusCode: 409, message: 'Domain already claimed' } };
    expect(extractErrorMessage(error, 'fallback')).toBe('Domain already claimed');
  });

  it('returns the fallback for unknown error shapes', () => {
    expect(extractErrorMessage(new Error('boom'), 'fallback')).toBe('fallback');
    expect(extractErrorMessage(undefined, 'fallback')).toBe('fallback');
    expect(extractErrorMessage({ body: {} }, 'fallback')).toBe('fallback');
  });
});

describe('ssoCallbackUrl', () => {
  it('builds the single shared callback url for every organization', () => {
    expect(ssoCallbackUrl('https://hub.example.com')).toBe('https://hub.example.com/api/v1/auth/sso/callback');
  });
});
