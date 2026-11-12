import { describe, expect, it } from 'vitest';

import { decryptSsoClientSecret, encryptSsoClientSecret, isEncryptedSsoClientSecret } from '../sso-secret-crypto.ts';

const PEPPER = 'test-better-auth-secret-at-least-32-chars-long';

describe('sso client secret crypto', () => {
  it('round-trips a secret through encrypt/decrypt', () => {
    const secret = 'super-secret-oauth-client-value';
    const encrypted = encryptSsoClientSecret(PEPPER, secret);
    expect(encrypted).not.toBe(secret);
    expect(isEncryptedSsoClientSecret(encrypted)).toBe(true);
    expect(decryptSsoClientSecret(PEPPER, encrypted)).toBe(secret);
  });

  it('produces a distinct ciphertext each call (random nonce)', () => {
    const a = encryptSsoClientSecret(PEPPER, 'same');
    const b = encryptSsoClientSecret(PEPPER, 'same');
    expect(a).not.toBe(b);
    expect(decryptSsoClientSecret(PEPPER, a)).toBe('same');
    expect(decryptSsoClientSecret(PEPPER, b)).toBe('same');
  });

  it('passes through a legacy plaintext value on decrypt', () => {
    expect(isEncryptedSsoClientSecret('legacy-plaintext')).toBe(false);
    expect(decryptSsoClientSecret(PEPPER, 'legacy-plaintext')).toBe('legacy-plaintext');
  });

  it('fails to decrypt under a different pepper', () => {
    const encrypted = encryptSsoClientSecret(PEPPER, 'secret');
    expect(() => decryptSsoClientSecret('a-different-pepper-value-at-least-32-chars', encrypted)).toThrow();
  });
});
