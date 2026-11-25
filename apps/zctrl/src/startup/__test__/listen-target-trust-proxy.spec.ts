import { describe, expect, it } from 'vitest';

import { DEFAULT_TRUSTED_PROXIES, resolveTrustProxy } from '../listen-target';

describe('resolveTrustProxy', () => {
  it('trusts only the co-located proxy by default', () => {
    expect(resolveTrustProxy({})).toEqual([...DEFAULT_TRUSTED_PROXIES]);
    expect(resolveTrustProxy({ BRIDGE_TRUST_PROXY: '' })).toEqual([...DEFAULT_TRUSTED_PROXIES]);
    expect(resolveTrustProxy({ BRIDGE_TRUST_PROXY: '   ' })).toEqual([...DEFAULT_TRUSTED_PROXIES]);
  });

  it('never defaults to trusting every peer', () => {
    expect(resolveTrustProxy({})).not.toBe(true);
  });

  it('accepts an explicit proxy address/CIDR list', () => {
    expect(resolveTrustProxy({ BRIDGE_TRUST_PROXY: '10.1.2.3' })).toEqual(['10.1.2.3']);
    expect(resolveTrustProxy({ BRIDGE_TRUST_PROXY: '127.0.0.1, 10.0.0.0/8' })).toEqual(['127.0.0.1', '10.0.0.0/8']);
  });

  it('supports disabling proxy trust entirely', () => {
    expect(resolveTrustProxy({ BRIDGE_TRUST_PROXY: 'false' })).toBe(false);
    expect(resolveTrustProxy({ BRIDGE_TRUST_PROXY: '0' })).toBe(false);
  });

  it('allows an explicit opt-in back to trusting every peer', () => {
    expect(resolveTrustProxy({ BRIDGE_TRUST_PROXY: 'true' })).toBe(true);
    expect(resolveTrustProxy({ BRIDGE_TRUST_PROXY: '1' })).toBe(true);
  });
});
