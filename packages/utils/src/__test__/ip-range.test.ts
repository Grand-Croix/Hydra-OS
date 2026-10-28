import { describe, expect, it } from 'vitest';
import { ipRangeBreadcrumb, ipRangeLabel, ipRangeSize, ipRangeUtilization } from '../ip-range';
import { ipv6ToBigInt } from '../ipv6';

describe('ipRangeSize', () => {
  it('counts an ipv4 range inclusively and ignores mask suffixes', () => {
    expect(ipRangeSize('10.0.0.10/24', '10.0.0.19/24')).toBe('10');
    expect(ipRangeSize('10.0.0.1', '10.0.0.1')).toBe('1');
  });

  it('counts an ipv6 range past the safe integer range', () => {
    expect(ipRangeSize('2001:db8::/64', '2001:db8::ffff:ffff:ffff:ffff/64')).toBe('18446744073709551616');
  });

  it('returns null for an unparseable bound', () => {
    expect(ipRangeSize('::ffff:10.0.0.1', '::ffff:10.0.0.9')).toBeNull();
    expect(ipRangeSize('nope', '10.0.0.1')).toBeNull();
  });
});

describe('ipv6ToBigInt', () => {
  it('expands a compressed address', () => {
    expect(ipv6ToBigInt('::1')).toBe(1n);
    expect(ipv6ToBigInt('1::')).toBe(1n << 112n);
  });
});

describe('ipRangeLabel', () => {
  it('joins the bounds with an en dash', () => {
    expect(ipRangeLabel({ start: '10.0.0.10', end: '10.0.0.20' })).toBe('10.0.0.10 – 10.0.0.20');
  });
});

describe('ipRangeUtilization', () => {
  it('shows used, size and the rounded percentage', () => {
    expect(ipRangeUtilization({ size: '3', usedCount: 1 })).toBe('1 of 3 (33.3%)');
  });

  it('drops the percentage for a size past the safe integer range', () => {
    expect(ipRangeUtilization({ size: '18446744073709551616', usedCount: 2 })).toBe('2 used');
  });

  it('is null without a size', () => {
    expect(ipRangeUtilization({ size: null, usedCount: 0 })).toBeNull();
  });
});

describe('ipRangeBreadcrumb', () => {
  it('labels loaded range data and falls back while loading', () => {
    expect(ipRangeBreadcrumb({ start: '10.0.0.1', end: '10.0.0.9' })).toBe('10.0.0.1 – 10.0.0.9');
    expect(ipRangeBreadcrumb(null)).toBe('IP Range');
  });
});
