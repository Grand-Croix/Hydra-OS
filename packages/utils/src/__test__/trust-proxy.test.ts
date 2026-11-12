import { describe, expect, it } from 'vitest';

import { resolveTrustProxyConfig, trustProxyBootWarning } from '../trust-proxy';

describe('resolveTrustProxyConfig', () => {
  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['whitespace', '   '],
    ['false', 'false'],
    ['0', '0'],
    ['00', '00'],
  ])('does not trust proxies when %s', (_label, value) => {
    expect(resolveTrustProxyConfig(value === undefined ? {} : { TRUST_PROXY: value })).toEqual({ setting: false });
  });

  it.each([
    ['1', 1],
    ['2', 2],
    [' 3 ', 3],
    ['10', 10],
  ])('treats numeric string %j as a hop count, never as boolean true', (value, hops) => {
    const { setting } = resolveTrustProxyConfig({ TRUST_PROXY: value });
    expect(setting).toBe(hops);
    expect(setting).not.toBe(true);
  });

  it("maps only the literal 'true' to trust-every-hop", () => {
    expect(resolveTrustProxyConfig({ TRUST_PROXY: 'true' })).toEqual({ setting: true });
  });

  it.each(['loopback', '10.0.0.0/8', '192.168.1.10', '10.0.0.0/255.0.0.0', '::1', 'fd00::/8', 'loopback, 192.168.0.0/16'])(
    'passes through address/preset list %j',
    (value) => {
      expect(resolveTrustProxyConfig({ TRUST_PROXY: value })).toEqual({ setting: value });
    },
  );

  it.each([
    'abc',
    'TRUE',
    'yes',
    '1.5',
    '-1',
    '+2',
    '1e1',
    '0x2',
    '99999999999999999999',
    '10.0.0.0/33',
    '300.0.0.1',
    'loopback,bogus',
    '127.0.0.1,,10.0.0.0',
    '1,2',
  ])('rejects malformed value %j', (value) => {
    expect(() => resolveTrustProxyConfig({ TRUST_PROXY: value })).toThrow(/Invalid TRUST_PROXY/);
  });
});

describe('trustProxyBootWarning', () => {
  it.each([undefined, 'false', '0'])('warns in production when TRUST_PROXY is %j', (value) => {
    const env = value === undefined ? { NODE_ENV: 'production' } : { NODE_ENV: 'production', TRUST_PROXY: value };
    expect(trustProxyBootWarning(env)).toMatch(/TRUST_PROXY is unset in production/);
  });

  it.each(['1', '2', 'loopback', '10.0.0.0/8'])('is silent in production for %j', (value) => {
    expect(trustProxyBootWarning({ NODE_ENV: 'production', TRUST_PROXY: value })).toBeNull();
  });

  it("warns in production when TRUST_PROXY is 'true'", () => {
    expect(trustProxyBootWarning({ NODE_ENV: 'production', TRUST_PROXY: 'true' })).toMatch(/client-forgeable/);
  });

  it('is silent outside production', () => {
    expect(trustProxyBootWarning({ NODE_ENV: 'development' })).toBeNull();
    expect(trustProxyBootWarning({ TRUST_PROXY: 'true' })).toBeNull();
  });
});
