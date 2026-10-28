import { describe, expect, it } from 'vitest';
import { parseCommissionSearch, parseFilterList, serializeFilterList, STAGE_IDS } from '../search';

describe('parseCommissionSearch', () => {
  it('round-trips a full search through parse and back', () => {
    const search = { stage: 'attention', filter: 'awaiting,reachable', attempt: 'job-1' };
    const parsed = parseCommissionSearch(search);
    expect(parsed).toEqual(search);
    expect(parseCommissionSearch({ ...parsed })).toEqual(parsed);
  });

  it('accepts every stage id and drops an unknown one', () => {
    for (const stage of STAGE_IDS) expect(parseCommissionSearch({ stage }).stage).toBe(stage);
    expect(parseCommissionSearch({ stage: 'scan' }).stage).toBeUndefined();
    expect(parseCommissionSearch({ stage: 3 }).stage).toBeUndefined();
  });

  it('keeps only the known filter ids, once each, and drops an empty list', () => {
    expect(parseCommissionSearch({ filter: 'reachable,bogus,awaiting,reachable' }).filter).toBe('reachable,awaiting');
    expect(parseCommissionSearch({ filter: 'bogus' }).filter).toBeUndefined();
    expect(parseCommissionSearch({ filter: ['awaiting'] }).filter).toBeUndefined();
  });

  it('drops an empty or non-string attempt', () => {
    expect(parseCommissionSearch({ attempt: '' }).attempt).toBeUndefined();
    expect(parseCommissionSearch({ attempt: 7 }).attempt).toBeUndefined();
    expect(parseCommissionSearch({}).attempt).toBeUndefined();
  });
});

describe('parseFilterList / serializeFilterList', () => {
  it('round-trips the filter ids through the comma-joined form', () => {
    expect(parseFilterList('awaiting,reachable')).toEqual(['awaiting', 'reachable']);
    expect(serializeFilterList(['awaiting', 'reachable'])).toBe('awaiting,reachable');
    expect(parseFilterList(serializeFilterList(parseFilterList('reachable')))).toEqual(['reachable']);
  });

  it('reads no filters as an empty list and writes an empty list as absent', () => {
    expect(parseFilterList(undefined)).toEqual([]);
    expect(serializeFilterList([])).toBeUndefined();
  });
});
