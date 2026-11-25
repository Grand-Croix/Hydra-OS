// Characterizes isValidHostMaskCidr() ahead of its replacement by isValidIpv4Cidr: a host (not only a
// network) address, IPv4 only, and a one- or two-digit mask from 0 to 32.
import { describe, expect, it } from 'vitest';

import { isValidHostMaskCidr } from '../cidr';

describe('isValidHostMaskCidr', () => {
  it.each([
    ['10.0.1.1/24', true],
    ['10.0.1.0/24', true],
    ['10.0.1.255/24', true],
    ['0.0.0.0/0', true],
    ['10.0.1.1/0', true],
    ['10.0.1.1/32', true],
    ['10.0.1.1/8', true],
    ['10.0.1.1/08', true],
    ['10.0.1.1/33', false],
    ['10.0.1.1/024', false],
    ['10.0.1.1/-1', false],
    ['10.0.1.1/+8', false],
    ['10.0.1.1/ 24', false],
    ['10.0.1.1/', false],
    ['10.0.1.1', false],
    ['10.0.1.1/24/1', false],
    ['10.0.1.256/24', false],
    ['010.0.1.1/24', false],
    [' 10.0.1.1/24', false],
    ['10.0.1/24', false],
    ['::1/128', false],
    ['2001:db8::1/64', false],
    ['/24', false],
    ['', false],
  ])('%s → %s', (value, expected) => {
    expect(isValidHostMaskCidr(value)).toBe(expected);
  });
});
