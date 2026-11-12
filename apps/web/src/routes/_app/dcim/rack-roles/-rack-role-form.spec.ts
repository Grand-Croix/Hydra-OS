// The create form rejects a malformed slug inline; the edit form keeps a legacy slug editable.
import { describe, expect, it } from 'vitest';
import { rackRoleCreateFormSchema, rackRoleEditFormSchema } from './-rack-role-form';

const valid = { name: 'Compute', slug: 'compute', color: '', description: '' };

describe('rack role form schemas', () => {
  it('create rejects a malformed slug, edit accepts the stored legacy one', () => {
    expect(rackRoleCreateFormSchema.safeParse({ ...valid, slug: 'Legacy_Slug' }).success).toBe(false);
    expect(rackRoleEditFormSchema.safeParse({ ...valid, slug: 'Legacy_Slug' }).success).toBe(true);
  });

  it.each([rackRoleCreateFormSchema, rackRoleEditFormSchema])('rejects a whitespace-only name or slug', (schema) => {
    expect(schema.safeParse({ ...valid, name: '   ' }).success).toBe(false);
    expect(schema.safeParse({ ...valid, slug: '   ' }).success).toBe(false);
  });

  it.each(['', '3366ff', '#3366FF'])('accepts color %j', (color) => {
    expect(rackRoleEditFormSchema.safeParse({ ...valid, color }).success).toBe(true);
  });

  it('rejects a color that is not 6-digit hex', () => {
    expect(rackRoleEditFormSchema.safeParse({ ...valid, color: 'not-a-color; background:url(x)' }).success).toBe(false);
  });
});
