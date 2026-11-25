import { UpdateVlanRequestSchema } from '@repo/api-client';
import { describe, expect, it } from 'vitest';
import { vlanEditRequestBody, vlanFormSchema, vlanFormSchemaFor, type VlanFormData } from './vlan-form';

const BASE: VlanFormData = {
  name: 'edge',
  vid: 100,
  status: 'ACTIVE',
  role: '',
  description: '',
  vrfId: '',
  zoneId: '',
  vlanGroupId: '',
  tagServers: true,
  tagBridges: true,
};

function withDescription(description: string): VlanFormData {
  return {
    name: BASE.name,
    vid: BASE.vid,
    status: BASE.status,
    role: BASE.role,
    description,
    vrfId: BASE.vrfId,
    zoneId: BASE.zoneId,
    vlanGroupId: BASE.vlanGroupId,
    tagServers: BASE.tagServers,
    tagBridges: BASE.tagBridges,
  };
}

describe('vlan form description', () => {
  it('rejects a marker, trims a plain description, and keeps a stored legacy value', () => {
    expect(vlanFormSchema.safeParse(withDescription('<img src=x>')).success).toBe(false);
    expect(vlanFormSchema.parse(withDescription('  edge vlan  ')).description).toBe('edge vlan');
    expect(vlanFormSchemaFor('rack 3/row').safeParse(withDescription('rack 3/row')).success).toBe(true);
    expect(vlanFormSchemaFor('rack 3/row').safeParse(withDescription('rack 3/row <x>')).success).toBe(false);
  });

  it('omits an unchanged description and sends a changed one', () => {
    const stored = 'rack 3/row';
    const unchanged = vlanEditRequestBody(withDescription(stored), stored);
    expect(unchanged).not.toHaveProperty('description');
    expect(UpdateVlanRequestSchema.safeParse(unchanged).success).toBe(true);

    const changed = vlanEditRequestBody(withDescription('customer traffic'), stored);
    expect(changed.description).toBe('customer traffic');
    expect(UpdateVlanRequestSchema.safeParse(changed).success).toBe(true);

    expect(vlanEditRequestBody(BASE, stored)).toHaveProperty('description', null);
    expect(vlanEditRequestBody(BASE, null)).not.toHaveProperty('description');
  });

  it('does not resend a legacy description after a whitespace-only edit', () => {
    const stored = 'rack 3/row';
    for (const edited of [`${stored} `, `  ${stored}`, `${stored}\n`]) {
      const parsed = vlanFormSchemaFor(stored).parse(withDescription(edited));
      const body = vlanEditRequestBody(parsed, stored);
      expect(body).not.toHaveProperty('description');
      expect(UpdateVlanRequestSchema.safeParse(body).success).toBe(true);
    }
    expect(vlanEditRequestBody(withDescription(stored), `  ${stored}  `)).not.toHaveProperty('description');
  });
});
