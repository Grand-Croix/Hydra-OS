import { describe, expect, it } from 'vitest';
import type { ZodTypeAny, z } from 'zod';
import { CreateDcimRackRequestSchema, DcimRackNameSchema, UpdateDcimRackRequestSchema } from '../dcim';

const ZONE_ID = '00000000-0000-4000-8000-111111111111';
const RACK_REST = { zoneId: ZONE_ID, heightU: 42 };
const DESCRIPTION = 'Rack name, 1–100 characters once surrounding whitespace is trimmed';

function issues(schema: ZodTypeAny, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

function parsedName(schema: ZodTypeAny, value: unknown): unknown {
  return (schema.parse(value) as { name?: unknown }).name;
}

describe('rack create name', () => {
  const nameIssues = (name: string) => issues(CreateDcimRackRequestSchema, { ...RACK_REST, name });

  it.each(['', '  ', '        ', '\t '])('rejects %j, which would render as a blank NAME cell', (name) => {
    expect(nameIssues(name)).toEqual(['Rack name is required']);
  });

  it('stores a padded name trimmed, so two paddings of one name cannot both be created', () => {
    expect(parsedName(CreateDcimRackRequestSchema, { ...RACK_REST, name: '  R01 ' })).toBe('R01');
  });

  it('accepts 100 characters and rejects 101', () => {
    expect(nameIssues('n'.repeat(100))).toEqual([]);
    expect(nameIssues('n'.repeat(101))).toEqual(['Rack name must be at most 100 characters']);
  });

  it('measures the length after trimming, so padding does not consume the budget', () => {
    expect(nameIssues(` ${'n'.repeat(100)} `)).toEqual([]);
  });
});

describe('rack update name', () => {
  it('stays optional, so a partial update that omits the name is accepted', () => {
    expect(issues(UpdateDcimRackRequestSchema, {})).toEqual([]);
  });

  it.each(['', '  ', '        ', '\t '])('rejects %j', (name) => {
    expect(issues(UpdateDcimRackRequestSchema, { name })).toEqual(['Rack name is required']);
  });

  it('stores a padded name trimmed', () => {
    expect(parsedName(UpdateDcimRackRequestSchema, { name: '  R01 ' })).toBe('R01');
  });

  it('accepts 100 characters and rejects 101', () => {
    expect(issues(UpdateDcimRackRequestSchema, { name: 'n'.repeat(100) })).toEqual([]);
    expect(issues(UpdateDcimRackRequestSchema, { name: 'n'.repeat(101) })).toEqual([
      'Rack name must be at most 100 characters',
    ]);
  });
});

describe(DESCRIPTION, () => {
  it('documents the bound on the shared schema, so no usage site restates it', () => {
    expect(DcimRackNameSchema.description).toBe(DESCRIPTION);
  });

  it.each([
    ['create', CreateDcimRackRequestSchema],
    ['update', UpdateDcimRackRequestSchema],
  ])('reaches the generated %s contract through the shared schema', (_field, schema) => {
    expect((schema as z.ZodObject<{ name: ZodTypeAny }>).shape.name.description).toBe(DESCRIPTION);
  });
});
