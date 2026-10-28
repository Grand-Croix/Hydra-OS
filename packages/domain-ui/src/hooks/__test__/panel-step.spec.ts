import { describe, expect, it } from 'vitest';

import { neighbourId } from '../panel-step';

const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

describe('neighbourId', () => {
  it('moves down to the next row', () => {
    expect(neighbourId(rows, 'a', 1)).toBe('b');
  });

  it('moves up to the previous row', () => {
    expect(neighbourId(rows, 'c', -1)).toBe('b');
  });

  it('stays on the first row when moving up', () => {
    expect(neighbourId(rows, 'a', -1)).toBe('a');
  });

  it('stays on the last row when moving down', () => {
    expect(neighbourId(rows, 'c', 1)).toBe('c');
  });

  it('returns undefined when the id is not on the page', () => {
    expect(neighbourId(rows, 'zzz', 1)).toBeUndefined();
    expect(neighbourId(rows, undefined, 1)).toBeUndefined();
  });
});
