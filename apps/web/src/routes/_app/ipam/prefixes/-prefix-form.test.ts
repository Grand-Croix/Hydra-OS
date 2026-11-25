import { describe, expect, it } from 'vitest';
import { PREFIX_FORM_DEFAULTS, type PrefixFormData, prefixFormSchema, toPrefixPayload } from './-prefix-form';

describe('toPrefixPayload', () => {
  it('sends null for every blank optional field', () => {
    expect(toPrefixPayload(PREFIX_FORM_DEFAULTS)).toEqual({
      status: 'ACTIVE',
      role: null,
      zoneId: null,
      vrfId: null,
      parentId: null,
      prefixRoleId: null,
      description: null,
    });
  });

  it('passes filled fields through', () => {
    const data: PrefixFormData = {
      status: 'RESERVED',
      role: 'MANAGEMENT',
      zoneId: 'zone-1',
      vrfId: 'vrf-1',
      parentId: 'prefix-1',
      prefixRoleId: 'role-1',
      description: 'mgmt',
    };
    expect(toPrefixPayload(data)).toEqual(data);
  });

  it('maps every schema field', () => {
    expect(Object.keys(toPrefixPayload(PREFIX_FORM_DEFAULTS)).sort()).toEqual(
      Object.keys(prefixFormSchema.shape).sort(),
    );
  });
});
