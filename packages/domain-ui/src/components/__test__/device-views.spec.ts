import { describe, expect, it } from 'vitest';

import { AIRFLOW_OPTIONS, airflowLabel, rackFactTarget } from '../device-views';

const rack = { id: 'rack-1', name: 'R12' };

describe('rackFactTarget', () => {
  it('names the rack with the position and face', () => {
    expect(rackFactTarget({ rack, position: 36, face: 'FRONT' })).toEqual({ id: 'rack-1', name: 'R12 · U36 Front' });
  });

  it('shows 0U for a device racked without a position', () => {
    expect(rackFactTarget({ rack, position: null, face: 'FRONT' })).toEqual({ id: 'rack-1', name: 'R12 · 0U' });
  });

  it('returns null for an unracked device', () => {
    expect(rackFactTarget(null)).toBeNull();
  });
});

describe('airflowLabel', () => {
  it('returns null for an unknown airflow so the detail row renders a dash', () => {
    expect(airflowLabel(null)).toBeNull();
    expect(airflowLabel(undefined)).toBeNull();
  });

  it('labels every airflow value', () => {
    expect(airflowLabel('SideToRear')).toBe('Side to rear');
    expect(AIRFLOW_OPTIONS.every((option) => option.label)).toBe(true);
  });
});
