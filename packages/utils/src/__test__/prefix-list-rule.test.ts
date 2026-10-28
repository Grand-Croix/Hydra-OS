import { describe, expect, it } from 'vitest';
import { prefixListRuleViolation } from '../prefix-list-rule';

const rule = (prefix: string | null, ge: number | null = null, le: number | null = null) => ({ prefix, ge, le });
const INVALID_CIDR = { field: 'prefix', message: 'Prefix must be valid CIDR notation' };
const HOST_BITS = { field: 'prefix', message: 'Prefix must be a network address (no host bits set)' };

describe('prefixListRuleViolation', () => {
  it('accepts an empty prefix without bounds', () => {
    expect(prefixListRuleViolation(rule(null), 'ipv4')).toBeNull();
  });

  it('requires a prefix when ge or le is set', () => {
    expect(prefixListRuleViolation(rule(null, 24, null), null)).toEqual({
      field: 'prefix',
      message: 'A prefix is required when ge or le is set',
    });
  });

  it('accepts a valid ipv4 network with bounds inside the range', () => {
    expect(prefixListRuleViolation(rule('10.0.0.0/8', 24, 32), 'ipv4')).toBeNull();
  });

  it('accepts a valid ipv6 network and a family-less list', () => {
    expect(prefixListRuleViolation(rule('2001:db8::/32', 48, 64), 'ipv6')).toBeNull();
    expect(prefixListRuleViolation(rule('2001:db8::/32'), null)).toBeNull();
  });

  it('rejects malformed cidr', () => {
    const bads = ['10.0.0.0', '10.0.0.0/33', '10.0.0.256/24', '2001:db8:::1/64', 'foo/8', '10.0.0.0/8/8'];
    for (const bad of [...bads, '2001:db8::/1e1', '2001:db8::/ 64', '2001:db8::/129', '2001:db8::/+64']) {
      expect(prefixListRuleViolation(rule(bad), null), bad).toEqual(INVALID_CIDR);
    }
  });

  it('rejects host bits', () => {
    expect(prefixListRuleViolation(rule('10.0.0.1/24'), null)).toEqual(HOST_BITS);
    expect(prefixListRuleViolation(rule('2001:db8::1/64'), null)).toEqual(HOST_BITS);
  });

  it('rejects a prefix from the other family', () => {
    expect(prefixListRuleViolation(rule('10.0.0.0/8'), 'ipv6')).toEqual({
      field: 'prefix',
      message: 'Prefix must use the ipv6 address family',
    });
    expect(prefixListRuleViolation(rule('2001:db8::/32'), 'ipv4')).toEqual({
      field: 'prefix',
      message: 'Prefix must use the ipv4 address family',
    });
  });

  it('anchors bound violations to the bound they concern', () => {
    expect(prefixListRuleViolation(rule('10.0.0.0/16', 8, null), 'ipv4')).toEqual({
      field: 'ge',
      message: 'ge must be greater than or equal to the prefix length',
    });
    expect(prefixListRuleViolation(rule('10.0.0.0/16', null, 8), 'ipv4')).toEqual({
      field: 'le',
      message: 'le must be greater than or equal to the prefix length',
    });
    expect(prefixListRuleViolation(rule('10.0.0.0/16', 40, null), 'ipv4')).toEqual({
      field: 'ge',
      message: 'ge cannot exceed 32',
    });
    expect(prefixListRuleViolation(rule('10.0.0.0/16', null, 40), 'ipv4')).toEqual({
      field: 'le',
      message: 'le cannot exceed 32',
    });
    expect(prefixListRuleViolation(rule('10.0.0.0/16', 28, 24), 'ipv4')).toEqual({
      field: 'le',
      message: 'ge must be less than or equal to le',
    });
  });
});
