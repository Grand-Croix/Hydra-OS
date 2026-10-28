import { describe, expect, it } from 'vitest';
import { countDistinctAcrossPairs } from '../count-distinct-across-pairs';

describe('countDistinctAcrossPairs', () => {
  it('counts a row once per wanted id on either side', () => {
    const counts = countDistinctAcrossPairs(
      [
        ['a', 'b'],
        ['b', null],
        ['c', 'a'],
      ],
      ['a', 'b'],
    );

    expect(Object.fromEntries(counts)).toEqual({ a: 2, b: 2 });
  });

  it('counts a row holding the same id on both sides once', () => {
    expect(countDistinctAcrossPairs([['a', 'a']], ['a']).get('a')).toBe(1);
  });

  it('returns an empty map when nothing matches', () => {
    expect(countDistinctAcrossPairs([[null, 'z']], ['a']).size).toBe(0);
  });
});
