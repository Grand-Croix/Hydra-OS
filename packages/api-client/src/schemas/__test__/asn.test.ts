import { describe, expect, it } from 'vitest';
import { ASN_MAX, ASN_MIN, ASN_RANGE_MESSAGE, AsnSchema, CreateAsnRequestSchema, UpdateAsnRequestSchema } from '../asn';

describe('ASN request schemas', () => {
  it('spans the full RFC 6793 4-byte range', () => {
    expect(ASN_MIN).toBe(1);
    expect(ASN_MAX).toBe(4294967295);
  });

  it.each([ASN_MIN, 64512, 2147483648, 4200000123, ASN_MAX])('accepts ASN %i', (asn) => {
    expect(CreateAsnRequestSchema.safeParse({ asn }).success).toBe(true);
    expect(UpdateAsnRequestSchema.safeParse({ asn }).success).toBe(true);
  });

  it.each([ASN_MIN - 1, ASN_MAX + 1])('rejects ASN %i with the range message', (asn) => {
    for (const schema of [CreateAsnRequestSchema, UpdateAsnRequestSchema]) {
      const result = schema.safeParse({ asn });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(ASN_RANGE_MESSAGE);
    }
  });

  it('rejects a non-integer ASN', () => {
    expect(CreateAsnRequestSchema.safeParse({ asn: 64512.5 }).success).toBe(false);
  });
});

describe('AsnSchema', () => {
  const asn = {
    id: '11111111-1111-4111-8111-111111111111',
    asn: 64512,
    description: null,
    asdot: null,
    organizationId: null,
    organization: null,
    sessionCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  it('accepts a zero session count', () => {
    expect(AsnSchema.safeParse(asn).success).toBe(true);
  });

  it('rejects a negative session count', () => {
    expect(AsnSchema.safeParse({ ...asn, sessionCount: -1 }).success).toBe(false);
  });
});
