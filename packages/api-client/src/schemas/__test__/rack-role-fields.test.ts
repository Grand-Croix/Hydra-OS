// Rack role writes reject junk colors, blank or oversized names and malformed new slugs,
// and store color as bare lowercase hex like the NetBox-sourced rows.
import { describe, expect, it } from 'vitest';
import {
  CreateDcimRackRoleRequestSchema,
  RACK_ROLE_COLOR_MESSAGE,
  UpdateDcimRackRoleRequestSchema,
} from '../rack-roles';
import { SLUG_MESSAGE } from '../slug';

const valid = { name: 'Compute', slug: 'compute' };

describe.each([
  ['CreateDcimRackRoleRequestSchema', CreateDcimRackRoleRequestSchema],
  ['UpdateDcimRackRoleRequestSchema', UpdateDcimRackRoleRequestSchema],
])('%s', (_label, schema) => {
  it.each([
    ['#3366FF', '3366ff'],
    ['3366ff', '3366ff'],
    ['  #AbCdEf  ', 'abcdef'],
  ])('stores color %j as %j', (color, stored) => {
    expect(schema.parse({ ...valid, color }).color).toBe(stored);
  });

  it.each(['not-a-color; background:url(x)', '<script>x</script>', '#fff', '##3366ff', 'red', ''])(
    'rejects color %j',
    (color) => {
      const result = schema.safeParse({ ...valid, color });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(RACK_ROLE_COLOR_MESSAGE);
    },
  );

  it.each(['', '   '])('rejects name %j', (name) => {
    expect(schema.safeParse({ ...valid, name }).success).toBe(false);
  });

  it.each(['', '   '])('rejects slug %j', (slug) => {
    expect(schema.safeParse({ ...valid, slug }).success).toBe(false);
  });

  it('trims the name and caps it at 100 characters', () => {
    expect(schema.parse({ ...valid, name: '  Compute  ' }).name).toBe('Compute');
    expect(schema.safeParse({ ...valid, name: 'a'.repeat(100) }).success).toBe(true);
    expect(schema.safeParse({ ...valid, name: 'a'.repeat(101) }).success).toBe(false);
    expect(schema.safeParse({ ...valid, name: 'x'.repeat(5000) }).success).toBe(false);
  });
});

describe('CreateDcimRackRoleRequestSchema slug', () => {
  it.each(['Bad Slug /?', 'Compute_1', 'compute--1'])('rejects the malformed slug %j', (slug) => {
    const result = CreateDcimRackRoleRequestSchema.safeParse({ ...valid, slug });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(SLUG_MESSAGE);
  });

  it('accepts a role without a color', () => {
    expect(CreateDcimRackRoleRequestSchema.parse(valid).color).toBeUndefined();
  });
});

describe('UpdateDcimRackRoleRequestSchema', () => {
  it('passes a legacy slug through for the record to compare with the stored one', () => {
    expect(UpdateDcimRackRoleRequestSchema.parse({ slug: '  Legacy_Slug  ' }).slug).toBe('Legacy_Slug');
  });

  it('keeps null as the way to clear the color', () => {
    expect(UpdateDcimRackRoleRequestSchema.parse({ color: null }).color).toBeNull();
  });

  it('accepts a partial body', () => {
    expect(UpdateDcimRackRoleRequestSchema.safeParse({}).success).toBe(true);
  });
});
