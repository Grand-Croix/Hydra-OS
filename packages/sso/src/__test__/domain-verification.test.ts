import { describe, expect, it } from 'vitest';
import {
  assertSsoVerificationLabel,
  generateSsoVerificationToken,
  ssoDomainVerificationStatus,
  ssoVerificationLabel,
  ssoVerificationRecordName,
  ssoVerificationRecordValue,
  txtRecordsProve,
} from '../domain-verification';

describe('verification record', () => {
  it('names the record under the _hydraos-sso label and prefixes the value', () => {
    expect(ssoVerificationRecordName('acme.com')).toBe('_hydraos-sso.acme.com');
    expect(ssoVerificationRecordValue('abc')).toBe('hydraos-sso-verification=abc');
  });

  it('takes a custom label for the record name', () => {
    expect(ssoVerificationRecordName('acme.com', '_hydraos-sso-dev')).toBe('_hydraos-sso-dev.acme.com');
  });

  it('generates long unguessable tokens', () => {
    const a = generateSsoVerificationToken();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(generateSsoVerificationToken()).not.toBe(a);
  });
});

describe('txtRecordsProve', () => {
  const token = 'tok123';

  it('accepts a single matching record', () => {
    expect(txtRecordsProve([['hydraos-sso-verification=tok123']], token)).toBe(true);
  });

  it('accepts the proof among unrelated records', () => {
    expect(txtRecordsProve([['v=spf1 -all'], ['hydraos-sso-verification=tok123']], token)).toBe(true);
  });

  it('joins the chunks of a long TXT record before comparing', () => {
    expect(txtRecordsProve([['hydraos-sso-verification=', 'tok', '123']], token)).toBe(true);
  });

  it('does not match across separate records', () => {
    expect(txtRecordsProve([['hydraos-sso-verification='], ['tok123']], token)).toBe(false);
  });

  it('rejects another token, a partial match and an empty answer', () => {
    expect(txtRecordsProve([['hydraos-sso-verification=other']], token)).toBe(false);
    expect(txtRecordsProve([['hydraos-sso-verification=tok123x']], token)).toBe(false);
    expect(txtRecordsProve([['xhydraos-sso-verification=tok123']], token)).toBe(false);
    expect(txtRecordsProve([], token)).toBe(false);
  });
});

describe('ssoDomainVerificationStatus', () => {
  const at = new Date();
  it('is verified when verifiedAt is set', () => {
    expect(ssoDomainVerificationStatus({ domainVerifiedAt: at, domainSupersededAt: null })).toBe('verified');
  });
  it('is superseded when another org displaced the claim', () => {
    expect(ssoDomainVerificationStatus({ domainVerifiedAt: null, domainSupersededAt: at })).toBe('superseded');
  });
  it('is pending otherwise', () => {
    expect(ssoDomainVerificationStatus({ domainVerifiedAt: null, domainSupersededAt: null })).toBe('pending');
  });
});

describe('verification label', () => {
  it('defaults to the built-in label when the variable is unset or blank', () => {
    expect(ssoVerificationLabel({})).toBe('_hydraos-sso');
    expect(ssoVerificationLabel({ SSO_VERIFICATION_LABEL: '  ' })).toBe('_hydraos-sso');
  });

  it('takes the configured label, trimmed', () => {
    expect(ssoVerificationLabel({ SSO_VERIFICATION_LABEL: ' _hydraos-sso-stg ' })).toBe('_hydraos-sso-stg');
  });

  it.each(['a.b', 'bad label', '-lead', 'trail-', 'a'.repeat(64)])('rejects %j as a DNS label', (value) => {
    expect(() => ssoVerificationLabel({ SSO_VERIFICATION_LABEL: value })).toThrow('SSO_VERIFICATION_LABEL');
  });

  it('asserts a valid label and throws on an invalid one', () => {
    expect(() => assertSsoVerificationLabel({})).not.toThrow();
    expect(() => assertSsoVerificationLabel({ SSO_VERIFICATION_LABEL: ' _hydraos-sso-stg ' })).not.toThrow();
    expect(() => assertSsoVerificationLabel({ SSO_VERIFICATION_LABEL: 'bad label' })).toThrow('SSO_VERIFICATION_LABEL');
  });
});
