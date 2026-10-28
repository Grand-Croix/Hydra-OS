import { describe, expect, it } from 'vitest';
import {
  INFINIBAND_GUID_SYSFS_PATTERN,
  guidStorageForms,
  guidsEqual,
  isValidGuid,
  isZeroGuid,
  normalizeGuid,
  toSysfsGuid,
} from '../infiniband-guid';

describe('normalizeGuid', () => {
  it.each([
    ['a088:c203:00e1:0000', 'a088c20300e10000'],
    ['0xA088C20300E10000', 'a088c20300e10000'],
    ['A088C20300E10000', 'a088c20300e10000'],
    ['a088.c203.00e1.0000', 'a088c20300e10000'],
    ['a088-c203-00e1-0000', 'a088c20300e10000'],
    ['  a088:c203:00e1:0000  ', 'a088c20300e10000'],
  ])('reads %s as %s', (input, expected) => {
    expect(normalizeGuid(input)).toBe(expected);
  });

  it.each([null, undefined, '', '   ', 'not-a-guid', 'a088c20300e1000', 'a088c20300e100001', '0x', 'g088c20300e10000'])(
    'returns null for %s instead of a truncated value',
    (input) => {
      expect(normalizeGuid(input)).toBeNull();
    },
  );

  it('left-pads only the numeric 0x form', () => {
    expect(normalizeGuid('0x2c90300a1b2c3')).toBe('0002c90300a1b2c3');
    expect(normalizeGuid('2c90300a1b2c3')).toBeNull();
    expect(normalizeGuid('0002:c903:00a1:b2c3')).toBe('0002c90300a1b2c3');
  });
});

describe('toSysfsGuid', () => {
  it('renders the sysfs form from any accepted input', () => {
    expect(toSysfsGuid('0xA088C20300E10000')).toBe('a088:c203:00e1:0000');
    expect(toSysfsGuid('a088:c203:00e1:0000')).toBe('a088:c203:00e1:0000');
  });

  it('throws on a value that is not a GUID', () => {
    expect(() => toSysfsGuid('a088c20300e1000')).toThrow(/not a 64-bit GUID/);
  });

  it('produces a value the sysfs pattern accepts', () => {
    expect(INFINIBAND_GUID_SYSFS_PATTERN.test(toSysfsGuid('a088c20300e10000'))).toBe(true);
  });
});

describe('isZeroGuid and isValidGuid', () => {
  it('flags the all-zero GUID in every form', () => {
    expect(isZeroGuid('0000:0000:0000:0000')).toBe(true);
    expect(isZeroGuid('0x0000000000000000')).toBe(true);
    expect(isZeroGuid('a088:c203:00e1:0000')).toBe(false);
  });

  it('accepts only well-formed non-zero GUIDs', () => {
    expect(isValidGuid('a088:c203:00e1:0000')).toBe(true);
    expect(isValidGuid('0000000000000000')).toBe(false);
    expect(isValidGuid('nope')).toBe(false);
    expect(isValidGuid(null)).toBe(false);
  });
});

describe('guidsEqual', () => {
  it('compares across separators and case', () => {
    expect(guidsEqual('a088:c203:00e1:0000', '0xA088C20300E10000')).toBe(true);
    expect(guidsEqual('a088:c203:00e1:0000', 'a088:c203:00e1:0001')).toBe(false);
  });

  it('never equates two unparseable values', () => {
    expect(guidsEqual('nope', 'nope')).toBe(false);
    expect(guidsEqual(null, null)).toBe(false);
  });
});

describe('guidStorageForms', () => {
  it('lists the sysfs, bare and 0x spellings', () => {
    expect(guidStorageForms('A088:C203:00E1:0000')).toEqual([
      'a088:c203:00e1:0000',
      'a088c20300e10000',
      '0xa088c20300e10000',
    ]);
  });

  it('is empty for anything that is not a GUID', () => {
    expect(guidStorageForms('nope')).toEqual([]);
    expect(guidStorageForms(null)).toEqual([]);
  });
});
