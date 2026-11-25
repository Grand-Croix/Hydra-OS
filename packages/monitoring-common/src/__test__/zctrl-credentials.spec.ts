// The zone controller's credential routes and telegraf-manager's secrets route both return plaintext secrets
// behind this gate.
import { describe, expect, it } from 'vitest';

import { ZCTRL_CREDENTIALS_TOKEN_HEADER, isCredentialsCaller } from '../zctrl-credentials';

const TOKEN = 'shared-token';

function request(remoteAddress: string, headers: Record<string, string> = {}) {
  return { socket: { remoteAddress }, headers };
}

const withToken = (token: string, remoteAddress = '127.0.0.1') =>
  request(remoteAddress, { [ZCTRL_CREDENTIALS_TOKEN_HEADER]: token });

describe('isCredentialsCaller', () => {
  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])(
    'admits a direct caller on %s that presents the token',
    (address) => {
      expect(isCredentialsCaller(withToken(TOKEN, address), TOKEN)).toBe(true);
    },
  );

  it.each([
    ['a local caller with no token', request('127.0.0.1')],
    ['a local caller with a wrong token of the same length', withToken('shared-tokem')],
    ['a local caller with a wrong token of another length', withToken('other')],
    ['a remote caller with the right token', withToken(TOKEN, '10.1.2.3')],
    [
      'a forwarded request with the right token',
      request('127.0.0.1', { [ZCTRL_CREDENTIALS_TOKEN_HEADER]: TOKEN, 'x-forwarded-for': '10.1.2.3' }),
    ],
  ])('refuses %s', (_label, req) => {
    expect(isCredentialsCaller(req, TOKEN)).toBe(false);
  });

  it('refuses every caller when no token is configured', () => {
    expect(isCredentialsCaller(withToken(''), undefined)).toBe(false);
    expect(isCredentialsCaller(request('127.0.0.1'), undefined)).toBe(false);
  });
});
