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
  clientId: 'brokkr-sso',
  clientSecret: 'super-secret',
  enabled: true,
  required: false,
  hasStoredSecret: false,
  rolesClaimName: '',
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
      clientId: 'brokkr-sso',
      clientSecret: 'super-secret',
      enabled: true,
      required: true,
      rolesClaimName: null,
    });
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
    const values = formValuesFromProvider({
      issuer: 'https://idp.example.com',
      domain: 'example.com',
      clientId: 'brokkr-sso',
      enabled: true,
      required: true,
      rolesClaimName: null,
    });
    expect(values.clientSecret).toBe('');
    expect(values.hasStoredSecret).toBe(true);
    expect(values.required).toBe(true);
    expect(values.rolesClaimName).toBe('');
  });

  it('carries through a configured rolesClaimName', () => {
    const values = formValuesFromProvider({
      issuer: 'https://idp.example.com',
      domain: 'example.com',
      clientId: 'brokkr-sso',
      enabled: true,
      required: true,
      rolesClaimName: 'roles',
    });
    expect(values.rolesClaimName).toBe('roles');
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
