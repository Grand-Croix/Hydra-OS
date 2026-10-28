import { describe, expect, it } from 'vitest';

import { networkScanSagaPayloadSchema } from '../network-scan.schema';

describe('networkScanSagaPayloadSchema', () => {
  it("accepts an IPv4 CIDR and keeps the hub's subnet string verbatim", () => {
    expect(networkScanSagaPayloadSchema.parse({ subnet: '10.0.0.0/24' }).subnet).toBe('10.0.0.0/24');
  });

  it("accepts an IPv6 CIDR and keeps the hub's subnet string verbatim", () => {
    expect(networkScanSagaPayloadSchema.parse({ subnet: 'fd00::/64' }).subnet).toBe('fd00::/64');
  });

  it('rejects a payload with no subnet because there is nothing to scan', () => {
    const result = networkScanSagaPayloadSchema.safeParse({});
    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(expect.objectContaining({ path: ['subnet'] }));
  });

  it('rejects a non-CIDR subnet with the Invalid CIDR notation message', () => {
    const result = networkScanSagaPayloadSchema.safeParse({ subnet: 'not-a-cidr' });
    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({ path: ['subnet'], message: expect.stringMatching(/Invalid CIDR notation/) }),
    );
  });

  it('accepts a /32 single-host route', () => {
    expect(networkScanSagaPayloadSchema.parse({ subnet: '10.0.0.1/32' }).subnet).toBe('10.0.0.1/32');
  });

  it('accepts a bare IP with no prefix as an implicit host route, matching Python ip_network', () => {
    expect(networkScanSagaPayloadSchema.parse({ subnet: '10.0.0.1' }).subnet).toBe('10.0.0.1');
  });

  it('rejects unknown payload keys so hub contract drift fails loudly', () => {
    const result = networkScanSagaPayloadSchema.safeParse({ subnet: '10.0.0.0/24', rogue: 'x' });
    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(expect.objectContaining({ code: 'unrecognized_keys' }));
  });
});
