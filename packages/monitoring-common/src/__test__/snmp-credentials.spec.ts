import { describe, expect, it } from 'vitest';

import { snmpV3CredentialsSchema, snmpV3ParamsSchema } from '../snmp-credentials';

describe('snmpV3CredentialsSchema', () => {
  it('opens an authNoPriv secret, which carries no privacy fields', () => {
    expect(snmpV3CredentialsSchema.safeParse({ user: 'u', authProtocol: 'SHA', authPass: 'ap' }).success).toBe(true);
  });

  // a sealed secret with an unexpected shape is refused rather than half-used
  it.each([
    ['an unknown key', { user: 'u', authProtocol: 'SHA', authPass: 'ap', extra: 'x' }],
    ['an empty passphrase', { user: 'u', authProtocol: 'SHA', authPass: '' }],
    ['an unknown protocol', { user: 'u', authProtocol: 'SHA1024', authPass: 'ap' }],
  ])('refuses %s', (_label, secret) => {
    expect(snmpV3CredentialsSchema.safeParse(secret).success).toBe(false);
  });
});

describe('snmpV3ParamsSchema', () => {
  // the zone controller pushes these params to the manager; passphrases only travel through the secret store
  it('drops any passphrase from what the zone controller pushes', () => {
    const params = snmpV3ParamsSchema.parse({
      user: 'u',
      auth_protocol: 'SHA256',
      priv_protocol: 'AES128',
      auth_pass: 'ap',
      priv_pass: 'pp',
    });

    expect(params).toEqual({ user: 'u', auth_protocol: 'SHA256', priv_protocol: 'AES128' });
  });

  it('takes a null privacy protocol for authNoPriv', () => {
    expect(snmpV3ParamsSchema.parse({ user: 'u', auth_protocol: 'SHA', priv_protocol: null }).priv_protocol).toBeNull();
  });
});
