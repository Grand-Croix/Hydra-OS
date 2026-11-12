import { describe, expect, it } from 'vitest';

import { ADDRESS_FAMILIES } from '../common/active-devices.service';
import { pingRequestSchema } from '../monitoring.schema';

describe('pingRequestSchema address_family', () => {
  it('defaults to ipmi so a caller that omits it keeps the pre-split behaviour', () => {
    const parsed = pingRequestSchema.parse({ device_id: '42' });
    expect(parsed.address_family).toBe('ipmi');
  });

  it('accepts every family the resolver can resolve', () => {
    for (const family of ADDRESS_FAMILIES) {
      expect(pingRequestSchema.parse({ device_id: '42', address_family: family }).address_family).toBe(family);
    }
  });

  it('rejects a family the resolver has no branch for', () => {
    expect(pingRequestSchema.safeParse({ device_id: '42', address_family: 'mgmt' }).success).toBe(false);
  });

  it('offers exactly the families active-devices can extract', () => {
    const options = pingRequestSchema.innerType().innerType().shape.address_family.removeDefault().options;
    expect([...options].sort()).toEqual([...ADDRESS_FAMILIES].sort());
  });
});
