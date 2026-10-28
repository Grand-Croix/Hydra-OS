import { describe, expect, it } from 'vitest';
import { nextFreeIpv4Prefix, prefixBreadcrumb, prefixSize, prefixUtilizationPercent } from '../prefix';

describe('prefixSize', () => {
  it('drops network and broadcast from an ipv4 prefix', () => {
    expect(prefixSize('10.0.0.0/24')).toBe('254');
    expect(prefixSize('10.0.0.0/30')).toBe('2');
  });

  it('keeps every address of a point-to-point or host ipv4 prefix', () => {
    expect(prefixSize('10.0.0.0/31')).toBe('2');
    expect(prefixSize('10.0.0.1/32')).toBe('1');
  });

  it('counts every ipv6 address past the safe integer range', () => {
    expect(prefixSize('2001:db8::/64')).toBe('18446744073709551616');
  });

  it('returns null for an unparseable prefix', () => {
    expect(prefixSize('10.0.0.0')).toBeNull();
    expect(prefixSize('10.0.0.0/33')).toBeNull();
  });
});

describe('prefixUtilizationPercent', () => {
  it('rounds down to two decimals', () => {
    expect(prefixUtilizationPercent('254', 1)).toBe(0.39);
    expect(prefixUtilizationPercent('254', 254)).toBe(100);
  });

  it('handles an ipv6 size', () => {
    expect(prefixUtilizationPercent('18446744073709551616', 10)).toBe(0);
  });

  it('returns null for an unknown or empty size', () => {
    expect(prefixUtilizationPercent(null, 3)).toBeNull();
    expect(prefixUtilizationPercent('0', 0)).toBeNull();
  });
});

describe('prefixBreadcrumb', () => {
  it('shows the cidr from loader data', () => {
    expect(prefixBreadcrumb({ prefix: '10.0.0.0/24' })).toBe('10.0.0.0/24');
  });

  it('falls back to the noun while loading', () => {
    expect(prefixBreadcrumb(null)).toBe('Prefix');
  });
});

describe('nextFreeIpv4Prefix', () => {
  it('returns the first aligned block of an empty parent', () => {
    expect(nextFreeIpv4Prefix('10.0.0.0/24', [], 26)).toBe('10.0.0.0/26');
  });

  it('skips blocks that overlap existing children', () => {
    expect(nextFreeIpv4Prefix('10.0.0.0/24', ['10.0.0.0/26', '10.0.0.70/32'], 26)).toBe('10.0.0.128/26');
  });

  it('skips a block covered by a larger existing child', () => {
    expect(nextFreeIpv4Prefix('10.0.0.0/24', ['10.0.0.0/25'], 27)).toBe('10.0.0.128/27');
  });

  it('returns null when the parent is full', () => {
    expect(nextFreeIpv4Prefix('10.0.0.0/24', ['10.0.0.0/25', '10.0.0.128/25'], 26)).toBeNull();
  });

  it('returns null for an ipv6 parent', () => {
    expect(nextFreeIpv4Prefix('2001:db8::/64', [], 72)).toBeNull();
  });
});
