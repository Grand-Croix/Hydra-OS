// Pins the one-release compatibility promise of this package: the header constant keeps its old export
// and its old bytes, because the value is an HTTP header that two deployed services already speak.
// A later edit that drops the alias or rewrites the value fails here.
import { describe, expect, it } from 'vitest';

import { BRIDGE_CREDENTIALS_TOKEN_HEADER, ZCTRL_CREDENTIALS_TOKEN_HEADER } from '../zctrl-credentials';

describe('retired bridge names', () => {
  it('keeps the credentials header as the same string', () => {
    expect(BRIDGE_CREDENTIALS_TOKEN_HEADER).toBe(ZCTRL_CREDENTIALS_TOKEN_HEADER);
  });

  it('keeps the header value on the wire', () => {
    expect(ZCTRL_CREDENTIALS_TOKEN_HEADER).toBe('x-bridge-credentials-token');
  });
});
