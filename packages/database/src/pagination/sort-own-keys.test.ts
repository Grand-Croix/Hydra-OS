// Proves a sort key naming an Object.prototype member is ignored like any unknown key, instead of
// resolving to the inherited member and throwing (a list endpoint answering 500).
import { describe, expect, it } from 'vitest';
import { paginateQuery, resolveSortTerms, type PaginationConfig } from './paginate';
import { paginateArray } from './paginate-array';

const prototypeKeys = ['constructor', '__proto__', 'toString', 'hasOwnProperty:desc'];

const items = [
  { id: 3, name: 'charlie' },
  { id: 1, name: 'alpha' },
  { id: 2, name: 'bravo' },
];

const config: PaginationConfig = {
  searchableFields: ['name'],
  sortableFields: { name: 'name', id: 'id' },
  defaultSort: [{ field: 'id', direction: 'desc' }],
};

describe('sort keys that name Object.prototype members', () => {
  it.each(prototypeKeys)('paginateArray ignores sort=%s and keeps the default order', (sort) => {
    const result = paginateArray(items, { sort }, config);
    expect(result.data.map((item) => item.id)).toEqual([3, 2, 1]);
  });

  it('paginateArray still honours a real key listed next to a prototype key', () => {
    const result = paginateArray(items, { sort: 'constructor,name:asc' }, config);
    expect(result.data.map((item) => item.name)).toEqual(['alpha', 'bravo', 'charlie']);
  });

  it('resolveSortTerms drops prototype keys', () => {
    expect(resolveSortTerms('constructor,__proto__', {})).toEqual([]);
    expect(resolveSortTerms(prototypeKeys.join(','), config.sortableFields ?? {})).toEqual([]);
  });

  it.each(prototypeKeys)('paginateQuery falls back to the default orderBy for sort=%s', async (sort) => {
    let findManyArgs: Record<string, unknown> | undefined;
    const delegate = {
      findMany: (args: Record<string, unknown>) => {
        findManyArgs = args;
        return Promise.resolve([]);
      },
      count: () => Promise.resolve(0),
    };
    await paginateQuery(delegate, { sort }, config);
    expect(findManyArgs?.orderBy).toEqual([{ id: 'desc' }]);
  });
});
