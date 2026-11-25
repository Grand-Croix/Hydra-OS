// proves which entry chunks the size budget check reports.
import { describe, expect, it } from 'vitest';

import { entrySizeViolations } from '../entry-size-budget.js';

const BUDGETS = { main: 1000, popup: 200 };

describe('entrySizeViolations', () => {
  it('reports nothing when each entry is within its budget', () => {
    expect(
      entrySizeViolations(
        [
          { name: 'main', bytes: 999 },
          { name: 'popup', bytes: 1 },
        ],
        BUDGETS,
      ),
    ).toEqual([]);
  });

  it('reports an entry over its budget with both numbers', () => {
    expect(entrySizeViolations([{ name: 'main', bytes: 1001 }], BUDGETS)).toEqual([
      'entry main is 1001 bytes, over its budget of 1000',
    ]);
  });

  it('reports an entry that has no budget', () => {
    expect(entrySizeViolations([{ name: 'extra', bytes: 5 }], BUDGETS)).toEqual(['entry extra has no size budget']);
  });

  it('accepts an entry equal to its budget', () => {
    expect(entrySizeViolations([{ name: 'popup', bytes: 200 }], BUDGETS)).toEqual([]);
  });
});
