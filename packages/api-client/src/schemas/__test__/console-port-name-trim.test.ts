import { describe, expect, it } from 'vitest';
import type { ZodTypeAny, z } from 'zod';
import {
  CreateDcimConsolePortRequestSchema,
  CreateDcimConsoleServerPortRequestSchema,
  DcimConsolePortNameSchema,
  DcimConsoleServerPortNameSchema,
  UpdateDcimConsolePortRequestSchema,
  UpdateDcimConsoleServerPortRequestSchema,
} from '../dcim';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const PORT_REST = { type: 'RJ45', deviceId: DEVICE_ID };

function issues(schema: ZodTypeAny, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

function parsedName(schema: ZodTypeAny, value: unknown): unknown {
  return (schema.parse(value) as { name?: unknown }).name;
}

const CREATE_CASES: Array<[string, ZodTypeAny]> = [
  ['Console port', CreateDcimConsolePortRequestSchema],
  ['Console server port', CreateDcimConsoleServerPortRequestSchema],
];

const UPDATE_CASES: Array<[string, ZodTypeAny]> = [
  ['Console port', UpdateDcimConsolePortRequestSchema],
  ['Console server port', UpdateDcimConsoleServerPortRequestSchema],
];

describe.each(CREATE_CASES)('%s create name', (label, schema) => {
  const nameIssues = (name: string) => issues(schema, { ...PORT_REST, name });

  it.each(['', '   ', '\t '])('rejects %j, which would render as a blank NAME cell', (name) => {
    expect(nameIssues(name)).toEqual([`${label} name is required`]);
  });

  it('stores a padded name trimmed', () => {
    expect(parsedName(schema, { ...PORT_REST, name: '  c1 ' })).toBe('c1');
  });

  it('accepts 100 characters and rejects 101', () => {
    expect(nameIssues('n'.repeat(100))).toEqual([]);
    expect(nameIssues('n'.repeat(101))).toEqual([`${label} name must be at most 100 characters`]);
  });

  it('measures the length after trimming, so padding does not consume the budget', () => {
    expect(nameIssues(` ${'n'.repeat(100)} `)).toEqual([]);
  });
});

describe.each(UPDATE_CASES)('%s update name', (label, schema) => {
  it('stays optional, so a partial update that omits the name is accepted', () => {
    expect(issues(schema, {})).toEqual([]);
  });

  it.each(['', '   ', '\t '])('rejects %j', (name) => {
    expect(issues(schema, { name })).toEqual([`${label} name is required`]);
  });

  it('stores a padded name trimmed', () => {
    expect(parsedName(schema, { name: '  c1 ' })).toBe('c1');
  });

  it('accepts 100 characters and rejects 101', () => {
    expect(issues(schema, { name: 'n'.repeat(100) })).toEqual([]);
    expect(issues(schema, { name: 'n'.repeat(101) })).toEqual([`${label} name must be at most 100 characters`]);
  });
});

const DESCRIBED_CASES: Array<[string, ZodTypeAny, ZodTypeAny, ZodTypeAny]> = [
  [
    'Console port name, 1\u2013100 characters once surrounding whitespace is trimmed',
    DcimConsolePortNameSchema,
    CreateDcimConsolePortRequestSchema,
    UpdateDcimConsolePortRequestSchema,
  ],
  [
    'Console server port name, 1\u2013100 characters once surrounding whitespace is trimmed',
    DcimConsoleServerPortNameSchema,
    CreateDcimConsoleServerPortRequestSchema,
    UpdateDcimConsoleServerPortRequestSchema,
  ],
];

describe.each(DESCRIBED_CASES)('%s', (description, nameSchema, createSchema, updateSchema) => {
  it('documents the bound on the shared schema, so no usage site restates it', () => {
    expect(nameSchema.description).toBe(description);
  });

  it.each([
    ['create', createSchema],
    ['update', updateSchema],
  ])('reaches the generated %s contract through the shared schema', (_field, schema) => {
    expect((schema as z.ZodObject<{ name: ZodTypeAny }>).shape.name.description).toBe(description);
  });
});
