import { describe, expect, it } from 'vitest';

import { pillValues, singlePillValue } from '../filter-pills';

const OUTCOMES = ['SUCCEEDED', 'FAILED', 'DENIED'] as const;
const pill = (field: string, operator: string, value: string) => ({ field, operator, value });

describe('pillValues', () => {
  it('returns undefined when no pill names the field', () => {
    expect(pillValues([pill('tier', 'eq', 'EVIDENCE')], 'outcome', OUTCOMES)).toBeUndefined();
  });

  it('ors eq pills together in option order', () => {
    expect(pillValues([pill('outcome', 'eq', 'DENIED'), pill('outcome', 'eq', 'FAILED')], 'outcome', OUTCOMES)).toEqual(
      ['FAILED', 'DENIED'],
    );
  });

  it('drops neq values from every option', () => {
    expect(pillValues([pill('outcome', 'neq', 'FAILED')], 'outcome', OUTCOMES)).toEqual(['SUCCEEDED', 'DENIED']);
  });

  it('matches values case-insensitively and ignores unknown values and operators', () => {
    expect(
      pillValues(
        [pill('outcome', 'eq', 'denied'), pill('outcome', 'eq', 'BOGUS'), pill('outcome', 'contains', 'FAIL')],
        'outcome',
        OUTCOMES,
      ),
    ).toEqual(['DENIED']);
  });
});

describe('singlePillValue', () => {
  it('returns the value when the pills narrow to exactly one', () => {
    expect(singlePillValue([pill('outcome', 'eq', 'FAILED')], 'outcome', OUTCOMES)).toBe('FAILED');
  });

  it('returns undefined when the pills keep several values', () => {
    expect(singlePillValue([pill('outcome', 'neq', 'FAILED')], 'outcome', OUTCOMES)).toBeUndefined();
  });
});
