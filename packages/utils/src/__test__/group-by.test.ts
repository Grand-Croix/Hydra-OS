import { describe, expect, it } from 'vitest';
import { groupBy } from '../group-by';

describe('groupBy', () => {
  it('keeps every item of a key in input order, so per-zone lists match the query order', () => {
    const rows = [
      { zone: 'a', id: 1 },
      { zone: 'b', id: 2 },
      { zone: 'a', id: 3 },
    ];

    const grouped = groupBy(rows, (row) => row.zone);

    expect([...grouped.keys()]).toEqual(['a', 'b']);
    expect(grouped.get('a')?.map((row) => row.id)).toEqual([1, 3]);
  });

  it('drops items without a key instead of grouping them under a placeholder', () => {
    const grouped = groupBy([{ zone: null }, { zone: 'a' }], (row) => row.zone);

    expect([...grouped.keys()]).toEqual(['a']);
  });
});
