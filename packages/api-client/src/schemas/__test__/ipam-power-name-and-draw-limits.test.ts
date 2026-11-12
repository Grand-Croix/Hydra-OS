// Every name here is the only thing identifying its row in a list or picker, and both draw columns
// are a Prisma `Int`. Proves trim + 1-100 on the names and the 4-byte ceiling on the draws.
import { describe, expect, it } from 'vitest';
import type { ZodTypeAny } from 'zod';
import { UpdateCloudInitTemplateSchema } from '../cloud-init-templates';
import {
  CreateDcimPowerOutletRequestSchema,
  CreateDcimPowerPortRequestSchema,
  UpdateDcimPowerOutletRequestSchema,
  UpdateDcimPowerPortRequestSchema,
} from '../dcim';
import {
  CreateVlanRequestSchema,
  CreateVrfRequestSchema,
  UpdateVlanRequestSchema,
  UpdateVrfRequestSchema,
} from '../ipam';
import { CreateVlanGroupRequestSchema, UpdateVlanGroupRequestSchema } from '../vlan-groups';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const DRAW_CEILING_MESSAGE = 'Power draw must be at most 2147483647 watts';

function issues(schema: ZodTypeAny, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

function parsedName(schema: { parse: (value: unknown) => { name?: string } }, value: unknown): string | undefined {
  return schema.parse(value).name;
}

const CREATE_CASES: Array<[string, ZodTypeAny, Record<string, unknown>]> = [
  ['VLAN', CreateVlanRequestSchema, { vid: 100 }],
  ['VLAN group', CreateVlanGroupRequestSchema, {}],
  ['VRF', CreateVrfRequestSchema, {}],
  ['Power port', CreateDcimPowerPortRequestSchema, { deviceId: DEVICE_ID }],
  ['Power outlet', CreateDcimPowerOutletRequestSchema, { deviceId: DEVICE_ID }],
];

const UPDATE_CASES: Array<[string, ZodTypeAny]> = [
  ['VLAN', UpdateVlanRequestSchema],
  ['VLAN group', UpdateVlanGroupRequestSchema],
  ['VRF', UpdateVrfRequestSchema],
  ['Power port', UpdateDcimPowerPortRequestSchema],
  ['Power outlet', UpdateDcimPowerOutletRequestSchema],
  ['Template', UpdateCloudInitTemplateSchema],
];

describe.each(CREATE_CASES)('%s create name', (label, schema, rest) => {
  const nameIssues = (name: string) => issues(schema, { ...rest, name });

  it.each([
    ['empty', ''],
    ['whitespace-only', '   '],
    ['tab-only', '\t '],
  ])('rejects an %s name as required', (_case, name) => {
    expect(nameIssues(name)).toEqual([`${label} name is required`]);
  });

  it('stores a padded name trimmed', () => {
    expect(parsedName(schema, { ...rest, name: '  edge-1  ' })).toBe('edge-1');
  });

  it.each([
    ['100 characters', 'n'.repeat(100)],
    ['100 characters with surrounding whitespace', ` ${'n'.repeat(100)} `],
  ])('accepts %s', (_case, name) => {
    expect(nameIssues(name)).toEqual([]);
  });

  it('rejects 101 characters with the limit in the message', () => {
    expect(nameIssues('n'.repeat(101))).toEqual([`${label} name must be at most 100 characters`]);
  });
});

describe.each(UPDATE_CASES)('%s update name', (label, schema) => {
  it('stays optional', () => {
    expect(issues(schema, {})).toEqual([]);
  });

  it.each(['   ', '\t '])('rejects %j as required', (name) => {
    expect(issues(schema, { name })).toEqual([`${label} name is required`]);
  });

  it('stores a padded name trimmed', () => {
    expect(parsedName(schema, { name: '  edge-1  ' })).toBe('edge-1');
  });

  it('accepts 100 characters and rejects 101', () => {
    expect(issues(schema, { name: 'n'.repeat(100) })).toEqual([]);
    expect(issues(schema, { name: 'n'.repeat(101) })).toEqual([`${label} name must be at most 100 characters`]);
  });
});

describe.each(['maximumDraw', 'allocatedDraw'])('power port %s', (field) => {
  const createIssues = (value: unknown) =>
    issues(CreateDcimPowerPortRequestSchema, { name: 'psu-1', deviceId: DEVICE_ID, [field]: value });

  it.each([0, 2147483647])('accepts %i, the range the Int column holds', (value) => {
    expect(createIssues(value)).toEqual([]);
  });

  it.each([2147483648, 1e30])('rejects %i instead of letting the Int column overflow', (value) => {
    expect(createIssues(value)).toEqual([DRAW_CEILING_MESSAGE]);
  });

  it.each([-1, 1.5])('rejects %j', (value) => {
    expect(createIssues(value)).toHaveLength(1);
  });

  it('accepts null on update to clear the value', () => {
    expect(issues(UpdateDcimPowerPortRequestSchema, { [field]: null })).toEqual([]);
  });

  it('rejects 2147483648 on update', () => {
    expect(issues(UpdateDcimPowerPortRequestSchema, { [field]: 2147483648 })).toEqual([DRAW_CEILING_MESSAGE]);
  });
});
