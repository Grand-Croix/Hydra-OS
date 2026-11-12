import { describe, expect, it } from 'vitest';
import type { ZodTypeAny } from 'zod';
import {
  CreateDcimFrontPortRequestSchema,
  CreateDcimRearPortRequestSchema,
  UpdateDcimFrontPortRequestSchema,
  UpdateDcimRearPortRequestSchema,
} from '../dcim';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const REAR_PORT_ID = '22222222-2222-4222-8222-222222222222';

function issues(schema: ZodTypeAny, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

function parsedName(schema: ZodTypeAny, value: unknown): unknown {
  return (schema.parse(value) as { name?: unknown }).name;
}

const CREATE_CASES: Array<[string, ZodTypeAny, Record<string, unknown>]> = [
  ['Front port', CreateDcimFrontPortRequestSchema, { type: 'LC', deviceId: DEVICE_ID, rearPortId: REAR_PORT_ID }],
  ['Rear port', CreateDcimRearPortRequestSchema, { type: 'LC', deviceId: DEVICE_ID }],
];

const UPDATE_CASES: Array<[string, ZodTypeAny]> = [
  ['Front port', UpdateDcimFrontPortRequestSchema],
  ['Rear port', UpdateDcimRearPortRequestSchema],
];

describe.each(CREATE_CASES)('%s create name', (label, schema, rest) => {
  const nameIssues = (name: string) => issues(schema, { ...rest, name });

  it.each(['', '   ', '\t '])('rejects %j, which would render as a blank NAME cell', (name) => {
    expect(nameIssues(name)).toEqual([`${label} name is required`]);
  });

  it('stores a padded name trimmed', () => {
    expect(parsedName(schema, { ...rest, name: '  p1  ' })).toBe('p1');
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
    expect(parsedName(schema, { name: '  p1  ' })).toBe('p1');
  });

  it('accepts 100 characters and rejects 101', () => {
    expect(issues(schema, { name: 'n'.repeat(100) })).toEqual([]);
    expect(issues(schema, { name: 'n'.repeat(101) })).toEqual([`${label} name must be at most 100 characters`]);
  });
});
