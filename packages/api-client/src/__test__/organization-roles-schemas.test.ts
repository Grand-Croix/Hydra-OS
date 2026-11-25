import { describe, expect, it } from 'vitest';

import { UpdateRolePermissionsRequestSchema } from '../schemas/organization-roles';

describe('UpdateRolePermissionsRequestSchema', () => {
  it('rejects an empty body without naming the fields', () => {
    const result = UpdateRolePermissionsRequestSchema.safeParse({});
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      'At least one updatable field must be provided',
    ]);
  });

  it('rejects a body carrying only unknown keys', () => {
    expect(UpdateRolePermissionsRequestSchema.safeParse({ slug: 'renamed' }).success).toBe(false);
  });

  it('accepts each field alone and a null description', () => {
    expect(UpdateRolePermissionsRequestSchema.safeParse({ name: 'A' }).success).toBe(true);
    expect(UpdateRolePermissionsRequestSchema.safeParse({ description: null }).success).toBe(true);
    expect(UpdateRolePermissionsRequestSchema.safeParse({ permissions: ['device:read'] }).success).toBe(true);
  });

  it('accepts the length bounds exactly', () => {
    expect(UpdateRolePermissionsRequestSchema.safeParse({ name: 'x'.repeat(50) }).success).toBe(true);
    expect(UpdateRolePermissionsRequestSchema.safeParse({ description: 'x'.repeat(200) }).success).toBe(true);
  });

  it('rejects an empty permission list, an empty or over-long name and an over-long description', () => {
    expect(UpdateRolePermissionsRequestSchema.safeParse({ permissions: [] }).success).toBe(false);
    expect(UpdateRolePermissionsRequestSchema.safeParse({ name: '' }).success).toBe(false);
    expect(UpdateRolePermissionsRequestSchema.safeParse({ name: 'x'.repeat(51) }).success).toBe(false);
    expect(UpdateRolePermissionsRequestSchema.safeParse({ description: 'x'.repeat(201) }).success).toBe(false);
  });
});
