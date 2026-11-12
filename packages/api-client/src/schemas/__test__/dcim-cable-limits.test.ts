import { describe, expect, it } from 'vitest';
import {
  CABLE_COLOR_MESSAGE,
  CABLE_LABEL_BLANK_MESSAGE,
  CABLE_LENGTH_MAX,
  CABLE_LENGTH_RANGE_MESSAGE,
  CreateDcimCableRequestSchema,
  DcimCableColorInputSchema,
  DcimCableLabelInputSchema,
  DcimCableLengthInputSchema,
  UpdateDcimCableRequestSchema,
} from '../dcim';

const create = {
  aTermination: { type: 'INTERFACE', id: '9edffaa3-4a6b-5816-a89e-ebf5b54908a6' },
  bTermination: { type: 'INTERFACE', id: '1b4ea4d4-2d8f-5a0f-9fd4-9a9a7f4d1d1e' },
};

describe('CreateDcimCableRequestSchema length', () => {
  it.each([-5, 0, Number.POSITIVE_INFINITY, 1e21, CABLE_LENGTH_MAX + 1])('rejects length %j', (length) => {
    expect(CreateDcimCableRequestSchema.safeParse({ ...create, length, lengthUnit: 'METERS' }).success).toBe(false);
  });

  it.each([0.5, 1, CABLE_LENGTH_MAX])('accepts length %j', (length) => {
    const result = CreateDcimCableRequestSchema.parse({ ...create, length, lengthUnit: 'METERS' });
    expect(result.length).toBe(length);
  });

  it('leaves an omitted length alone', () => {
    expect(CreateDcimCableRequestSchema.parse(create).length).toBeUndefined();
  });
});

describe('CreateDcimCableRequestSchema color', () => {
  it.each(['#aabbcc', 'aabbcc', '#AABBCC'])('accepts color %j unchanged', (color) => {
    expect(CreateDcimCableRequestSchema.parse({ ...create, color }).color).toBe(color);
  });

  it.each(['red', '#abc', 'not-a-color', '#aabbcc11', ''])('rejects color %j', (color) => {
    expect(CreateDcimCableRequestSchema.safeParse({ ...create, color }).success).toBe(false);
  });
});

describe('CreateDcimCableRequestSchema label', () => {
  it('rejects a whitespace-only label', () => {
    expect(CreateDcimCableRequestSchema.safeParse({ ...create, label: '   ' }).success).toBe(false);
  });

  it('trims a padded label', () => {
    expect(CreateDcimCableRequestSchema.parse({ ...create, label: ' A1 ' }).label).toBe('A1');
  });
});

describe('UpdateDcimCableRequestSchema', () => {
  it.each([-5, 0, Number.POSITIVE_INFINITY, 1e21, CABLE_LENGTH_MAX + 1])('rejects length %j', (length) => {
    expect(UpdateDcimCableRequestSchema.safeParse({ length }).success).toBe(false);
  });

  it.each([0.5, CABLE_LENGTH_MAX])('accepts length %j', (length) => {
    expect(UpdateDcimCableRequestSchema.parse({ length }).length).toBe(length);
  });

  it.each(['red', '#abc', 'not-a-color'])('rejects color %j', (color) => {
    expect(UpdateDcimCableRequestSchema.safeParse({ color }).success).toBe(false);
  });

  it.each(['#aabbcc', 'aabbcc'])('accepts color %j', (color) => {
    expect(UpdateDcimCableRequestSchema.parse({ color }).color).toBe(color);
  });

  it('rejects a whitespace-only label but trims a padded one', () => {
    expect(UpdateDcimCableRequestSchema.safeParse({ label: '   ' }).success).toBe(false);
    expect(UpdateDcimCableRequestSchema.parse({ label: ' A1 ' }).label).toBe('A1');
  });

  it('still clears label, color and length with null', () => {
    expect(UpdateDcimCableRequestSchema.parse({ label: null, color: null, length: null })).toMatchObject({
      label: null,
      color: null,
      length: null,
    });
  });
});

describe('cable form-input schemas', () => {
  it.each(['', '   '])('reads %j as not set', (value) => {
    expect(DcimCableColorInputSchema.parse(value)).toBe('');
    expect(DcimCableLengthInputSchema.parse(value)).toBe('');
  });

  it('trims the value it hands to the request schema', () => {
    expect(DcimCableLabelInputSchema.parse(' A1 ')).toBe('A1');
    expect(DcimCableColorInputSchema.parse(' #aabbcc ')).toBe('#aabbcc');
    expect(DcimCableLengthInputSchema.parse(' 12.5 ')).toBe('12.5');
  });

  it('keeps an empty label empty but rejects whitespace alone', () => {
    expect(DcimCableLabelInputSchema.parse('')).toBe('');
    const result = DcimCableLabelInputSchema.safeParse('   ');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(CABLE_LABEL_BLANK_MESSAGE);
  });

  it.each(['red', '#abc', 'not-a-color'])('rejects color %j with the shared message', (color) => {
    const result = DcimCableColorInputSchema.safeParse(color);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(CABLE_COLOR_MESSAGE);
  });

  it.each(['-5', '0', 'Infinity', '1e21', '5abc', String(CABLE_LENGTH_MAX + 1)])(
    'rejects length %j with the shared message',
    (length) => {
      const result = DcimCableLengthInputSchema.safeParse(length);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(CABLE_LENGTH_RANGE_MESSAGE);
    },
  );

  it.each(['0.5', '1', String(CABLE_LENGTH_MAX)])('accepts length %j', (length) => {
    expect(DcimCableLengthInputSchema.parse(length)).toBe(length);
  });

  it.each(['aabbcc', '#aabbcc', '#AABBCC'])('accepts color %j with or without the leading hash', (color) => {
    expect(DcimCableColorInputSchema.parse(color)).toBe(color);
  });
});
