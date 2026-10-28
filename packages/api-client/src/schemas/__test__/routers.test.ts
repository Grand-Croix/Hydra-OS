import { describe, expect, it } from 'vitest';
import { ASN_MAX, ASN_MIN, ASN_RANGE_MESSAGE, OptionalAsnInputSchema } from '../asn';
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
