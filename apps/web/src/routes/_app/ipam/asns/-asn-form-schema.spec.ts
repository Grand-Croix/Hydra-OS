import { ASN_MAX, ASN_MIN, ASN_RANGE_MESSAGE } from '@repo/api-client';
import { describe, expect, it } from 'vitest';
import { asnFormSchema } from './-asn-form-schema';

const base = { description: '' };

describe('asnFormSchema', () => {
  it.each([ASN_MIN, ASN_MAX])('accepts ASN %i', (asn) => {
    expect(asnFormSchema.safeParse({ ...base, asn }).success).toBe(true);
  });

  it('coerces a string ASN at the 4-byte ceiling to a number', () => {
    const result = asnFormSchema.safeParse({ ...base, asn: String(ASN_MAX) });
    expect(result.success).toBe(true);
    expect(result.data?.asn).toBe(ASN_MAX);
  });

  it.each([ASN_MIN - 1, ASN_MAX + 1, String(ASN_MAX + 1), ''])('rejects ASN %j with the range message', (asn) => {
    const result = asnFormSchema.safeParse({ ...base, asn });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(ASN_RANGE_MESSAGE);
  });

  it.each(['64512.5', 'abc'])('rejects non-integer ASN input %j', (asn) => {
    expect(asnFormSchema.safeParse({ ...base, asn }).success).toBe(false);
  });
});
