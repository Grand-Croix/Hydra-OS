import { describe, expect, it } from 'vitest';
import { hardwareString, isHardwarePlaceholder } from '../hardware-string';

describe('isHardwarePlaceholder', () => {
  it.each([
    '',
    '   ',
    'To Be Filled By O.E.M.',
    'Default string',
    'Not Applicable',
    'Not Specified',
    'Unknown',
    'None',
    '0',
    '00000000',
    '01234567890123456789AB',
    'System Serial Number',
    'System Manufacturer',
    'Free Form Asset Tag',
    'Chassis Asset Tag',
    'NA',
    'n/a',
  ])('flags BIOS filler %j as a placeholder', (value) => {
    expect(isHardwarePlaceholder(value)).toBe(true);
  });

  it.each(['Dell Inc.', 'SN-ABC-123', 'aa:bb:cc:dd:ee:ff', '550e8400-e29b-41d4-a716-446655440000'])(
    'keeps real identifier %j',
    (value) => {
      expect(isHardwarePlaceholder(value)).toBe(false);
    },
  );
});

describe('hardwareString', () => {
  const schema = hardwareString();

  it('nulls fillers only the anchored placeholder list catches and keeps real content', () => {
    expect(schema.parse('01234567890123456789AB')).toBeNull();
    expect(schema.parse('System Serial Number')).toBeNull();
    expect(schema.parse('Dell Inc.')).toBe('Dell Inc.');
  });

  it('still nulls fillers only the substring list catches', () => {
    expect(schema.parse('Chassis Asset Tag 01')).toBeNull();
    expect(schema.parse('Default string 2')).toBeNull();
  });
});
