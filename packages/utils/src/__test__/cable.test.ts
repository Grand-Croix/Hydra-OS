import { describe, expect, it } from 'vitest';
import {
  CABLE_PORT_SLUGS,
  CABLE_PORT_TYPE_BY_SLUG,
  cableLabel,
  cableLengthLabel,
  cableLengthMeters,
  cableTypeLabel,
  isCablePortSlug,
  isOneEnded,
  pathLengthLabel,
} from '../cable';

describe('cable labels', () => {
  it('falls back to the short id when a cable has no label', () => {
    expect(cableLabel({ id: '6f1c2a90-0000-4000-8000-000000000000', label: null })).toBe('#6f1c2a90');
    expect(cableLabel({ id: 'x', label: 'C-12' })).toBe('C-12');
  });

  it('keeps coded types upper case and capitalizes words', () => {
    expect(['CAT6A', 'MMF_OM4', 'DAC', 'POWER', 'COAX', 'OTHER'].map(cableTypeLabel)).toEqual([
      'CAT6A',
      'MMF OM4',
      'DAC',
      'Power',
      'Coax',
      'Other',
    ]);
    expect(cableTypeLabel(null)).toBeNull();
  });

  it('formats a length with its unit suffix', () => {
    expect(cableLengthLabel({ length: 3, lengthUnit: 'METERS' })).toBe('3 m');
    expect(cableLengthLabel({ length: 12, lengthUnit: 'FEET' })).toBe('12 ft');
    expect(cableLengthLabel({ length: null, lengthUnit: 'METERS' })).toBeNull();
  });

  it('is one-ended when either side is missing', () => {
    expect(isOneEnded({ aTermination: {}, bTermination: null })).toBe(true);
    expect(isOneEnded({ aTermination: {}, bTermination: {} })).toBe(false);
  });

  it('converts lengths to meters and leaves unscaled lengths unknown', () => {
    expect(cableLengthMeters({ length: 3, lengthUnit: 'METERS' })).toBe(3);
    expect(cableLengthMeters({ length: 250, lengthUnit: 'CENTIMETERS' })).toBe(2.5);
    expect(cableLengthMeters({ length: 10, lengthUnit: 'FEET' })).toBeCloseTo(3.048);
    expect(cableLengthMeters({ length: 3, lengthUnit: null })).toBeNull();
    expect(cableLengthMeters({ length: null, lengthUnit: 'METERS' })).toBeNull();
  });

  it('labels a path length in meters and feet', () => {
    expect(pathLengthLabel(1, true)).toBe('1 m / 3.28 ft');
    expect(pathLengthLabel(4.5, false)).toBe('4.5+ m / 14.76+ ft');
    expect(pathLengthLabel(null, true)).toBeNull();
  });

  it('maps every port type to a slug and back', () => {
    for (const [type, slug] of Object.entries(CABLE_PORT_SLUGS)) {
      expect(CABLE_PORT_TYPE_BY_SLUG[slug]).toBe(type);
    }
    expect(isCablePortSlug('front-port')).toBe(true);
    expect(isCablePortSlug('FRONT_PORT')).toBe(false);
    expect(isCablePortSlug('toString')).toBe(false);
  });
});
