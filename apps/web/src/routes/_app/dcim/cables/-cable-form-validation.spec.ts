import { CABLE_LENGTH_MAX } from '@repo/api-client';
import { describe, expect, it } from 'vitest';
import { editSchema, toUpdateCableBody } from './$cableId/edit';
import { createSchema } from './create';

const metadata = {
  type: '',
  status: '',
  label: '',
  color: '',
  length: '',
  lengthUnit: '',
  description: '',
  cableDetails: '',
} as const;

const create = {
  ...metadata,
  aOwnerId: 'a',
  aType: 'INTERFACE',
  aPortId: '9edffaa3-4a6b-5816-a89e-ebf5b54908a6',
  bOwnerId: 'b',
  bType: 'INTERFACE',
  bPortId: '1b4ea4d4-2d8f-5a0f-9fd4-9a9a7f4d1d1e',
};

const forms = [
  ['create', createSchema, create],
  ['edit', editSchema, metadata],
] as const;

describe.each(forms)('customer cable %s form', (_name, schema, base) => {
  it.each(['-5', '0', 'Infinity', '1e21', String(CABLE_LENGTH_MAX + 1), 'abc', '5abc'])(
    'rejects length %j',
    (length) => {
      expect(schema.safeParse({ ...base, length }).success).toBe(false);
    },
  );

  it.each(['0.5', '1', String(CABLE_LENGTH_MAX), ''])('accepts length %j', (length) => {
    expect(schema.safeParse({ ...base, length }).success).toBe(true);
  });

  it.each(['red', 'not-a-color', '#abc'])('rejects color %j', (color) => {
    expect(schema.safeParse({ ...base, color }).success).toBe(false);
  });

  it.each(['#aabbcc', 'aabbcc', ''])('accepts color %j', (color) => {
    expect(schema.safeParse({ ...base, color }).success).toBe(true);
  });

  it('rejects a whitespace-only label but accepts an empty or filled one', () => {
    expect(schema.safeParse({ ...base, label: '   ' }).success).toBe(false);
    expect(schema.safeParse(base).success).toBe(true);
    expect(schema.safeParse({ ...base, label: 'A1' }).success).toBe(true);
  });
});

describe('cable edit request body', () => {
  it('clears a stored color when the swatch is emptied', () => {
    expect(toUpdateCableBody(metadata).color).toBeNull();
  });

  it('sends a chosen color unchanged', () => {
    expect(toUpdateCableBody({ ...metadata, color: '#aabbcc' }).color).toBe('#aabbcc');
    expect(toUpdateCableBody({ ...metadata, color: 'aabbcc' }).color).toBe('aabbcc');
  });

  it('clears the fields that are left blank, but leaves a blank status unchanged', () => {
    expect(toUpdateCableBody(metadata)).toEqual({
      type: null,
      status: undefined,
      label: null,
      color: null,
      length: null,
      lengthUnit: null,
      description: null,
      cableDetails: null,
    });
  });
});
