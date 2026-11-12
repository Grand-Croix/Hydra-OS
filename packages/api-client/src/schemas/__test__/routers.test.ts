import { describe, expect, it } from 'vitest';
import { ASN_MAX, ASN_MIN, ASN_RANGE_MESSAGE, OptionalAsnInputSchema } from '../asn';
import { ROLE_DESCRIPTOR_MAX_LENGTH } from '../device-core';
import { UpdateRouterRequestSchema } from '../routers';

describe('UpdateRouterRequestSchema bgpAsn', () => {
  it.each([ASN_MIN, 2147483648, 4200000123, ASN_MAX])('accepts bgpAsn %i', (bgpAsn) => {
    expect(UpdateRouterRequestSchema.safeParse({ bgpAsn }).success).toBe(true);
  });

  it('accepts a null or omitted bgpAsn', () => {
    expect(UpdateRouterRequestSchema.safeParse({ bgpAsn: null }).success).toBe(true);
    expect(UpdateRouterRequestSchema.safeParse({}).success).toBe(true);
  });

  it.each([ASN_MIN - 1, ASN_MAX + 1])('rejects bgpAsn %i with the range message', (bgpAsn) => {
    const result = UpdateRouterRequestSchema.safeParse({ bgpAsn });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(ASN_RANGE_MESSAGE);
  });

  it('rejects a non-integer bgpAsn', () => {
    expect(UpdateRouterRequestSchema.safeParse({ bgpAsn: 64512.5 }).success).toBe(false);
  });
});

describe('OptionalAsnInputSchema', () => {
  it.each(['', '  ', String(ASN_MIN), '2147483648', String(ASN_MAX)])('accepts %j', (value) => {
    expect(OptionalAsnInputSchema.safeParse(value).success).toBe(true);
  });

  it.each([String(ASN_MIN - 1), String(ASN_MAX + 1), '64512.5', 'abc', '-1'])(
    'rejects %j with the range message',
    (value) => {
      const result = OptionalAsnInputSchema.safeParse(value);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(ASN_RANGE_MESSAGE);
    },
  );

  it('trims surrounding whitespace', () => {
    expect(OptionalAsnInputSchema.parse(' 4200000123 ')).toBe('4200000123');
  });
});

// Router type has no enum behind it, so the request schema is the only thing keeping a blank or
// runaway value out of the ROUTER TYPE column.
describe('UpdateRouterRequestSchema routerType', () => {
  it('trims a padded router type and keeps free text outside the documented examples', () => {
    expect(UpdateRouterRequestSchema.parse({ routerType: '  edge  ' }).routerType).toBe('edge');
    expect(UpdateRouterRequestSchema.parse({ routerType: 'transit-peering' }).routerType).toBe('transit-peering');
  });

  it('accepts null to clear it, and an omitted field to leave it alone', () => {
    expect(UpdateRouterRequestSchema.parse({ routerType: null }).routerType).toBeNull();
    expect(UpdateRouterRequestSchema.parse({}).routerType).toBeUndefined();
  });

  it.each(['', '   ', '\t\n'])('rejects %j, which would render as a blank column', (routerType) => {
    const result = UpdateRouterRequestSchema.safeParse({ routerType });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Router type cannot be blank');
  });

  it(`measures the ${ROLE_DESCRIPTOR_MAX_LENGTH}-character cap after trimming, not before`, () => {
    const paddedAtLimit = `   ${'x'.repeat(ROLE_DESCRIPTOR_MAX_LENGTH)}   `;
    expect(UpdateRouterRequestSchema.parse({ routerType: paddedAtLimit }).routerType).toBe(
      'x'.repeat(ROLE_DESCRIPTOR_MAX_LENGTH),
    );
  });

  it(`accepts ${ROLE_DESCRIPTOR_MAX_LENGTH} characters and rejects one more`, () => {
    expect(UpdateRouterRequestSchema.safeParse({ routerType: 'x'.repeat(ROLE_DESCRIPTOR_MAX_LENGTH) }).success).toBe(
      true,
    );
    const result = UpdateRouterRequestSchema.safeParse({ routerType: 'x'.repeat(ROLE_DESCRIPTOR_MAX_LENGTH + 1) });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(`Router type must be at most ${ROLE_DESCRIPTOR_MAX_LENGTH} characters`);
  });
});
