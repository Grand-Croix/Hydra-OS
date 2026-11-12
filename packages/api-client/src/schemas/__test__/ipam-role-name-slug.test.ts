// A blank slug must not take the unique slot, and name/slug are capped at 100 characters once trimmed.
import { describe, expect, it } from 'vitest';
import { CreateIpamPrefixVlanRoleRequestSchema, UpdateIpamPrefixVlanRoleRequestSchema } from '../ipam-roles';

describe.each([
  ['CreateIpamPrefixVlanRoleRequestSchema', CreateIpamPrefixVlanRoleRequestSchema],
  ['UpdateIpamPrefixVlanRoleRequestSchema', UpdateIpamPrefixVlanRoleRequestSchema],
])('%s name and slug', (_label, schema) => {
  it('trims surrounding whitespace before storing', () => {
    expect(schema.parse({ name: '  Uplink  ', slug: '  uplink  ' })).toMatchObject({ name: 'Uplink', slug: 'uplink' });
  });

  it.each(['', '   '])('rejects slug %j', (slug) => {
    expect(schema.safeParse({ name: 'Uplink', slug }).success).toBe(false);
  });

  it.each(['', '   '])('rejects name %j', (name) => {
    expect(schema.safeParse({ name, slug: 'uplink' }).success).toBe(false);
  });

  it('accepts 100 characters and rejects 101', () => {
    const at = 'a'.repeat(100);
    const over = 'a'.repeat(101);
    expect(schema.safeParse({ name: at, slug: at }).success).toBe(true);
    expect(schema.safeParse({ name: over, slug: 'uplink' }).success).toBe(false);
    expect(schema.safeParse({ name: 'Uplink', slug: over }).success).toBe(false);
  });

  it('rejects the 5000-character name', () => {
    expect(schema.safeParse({ name: 'x'.repeat(5000), slug: 'uplink' }).success).toBe(false);
  });
});

describe('UpdateIpamPrefixVlanRoleRequestSchema partial body', () => {
  it.each([{}, { weight: 500 }])('accepts %j without name or slug', (body) => {
    expect(UpdateIpamPrefixVlanRoleRequestSchema.safeParse(body).success).toBe(true);
  });
});
