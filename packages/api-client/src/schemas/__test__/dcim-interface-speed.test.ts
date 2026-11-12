// Interface speed must be a positive integer that fits the int4 column on create and update.
import { describe, expect, it } from 'vitest';
import { CreateDcimInterfaceRequestSchema, UpdateDcimInterfaceRequestSchema } from '../dcim';

const DEVICE = 'a3d8fd4a-5a07-4a37-a1ed-7ad5e2d16bd3';

describe.each([
  ['CreateDcimInterfaceRequestSchema', CreateDcimInterfaceRequestSchema, { name: 'eth0', deviceId: DEVICE }],
  ['UpdateDcimInterfaceRequestSchema', UpdateDcimInterfaceRequestSchema, {}],
])('%s speed', (_label, schema, base) => {
  it.each([1, 25000000, 2147483647])('accepts %i', (speed) => {
    expect(schema.safeParse({ ...base, speed }).success).toBe(true);
  });

  it.each([0, -1000, 1.5, 2147483648, 1e21])('rejects %d', (speed) => {
    expect(schema.safeParse({ ...base, speed }).success).toBe(false);
  });
});
