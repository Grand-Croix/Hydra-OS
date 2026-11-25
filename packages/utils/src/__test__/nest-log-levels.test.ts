import { describe, expect, it } from 'vitest';

import { LOG_LEVEL_NAMES, resolveNestLogLevels } from '../nest-log-levels';

describe('resolveNestLogLevels', () => {
  // a level must never hide anything more severe than itself, or errors vanish at quiet levels
  it('prints the named level and everything more severe', () => {
    expect(resolveNestLogLevels('debug')).toEqual(['debug', 'log', 'warn', 'error', 'fatal']);
    expect(resolveNestLogLevels('error')).toEqual(['error', 'fatal']);
  });

  // operators set the bridge names (info, warning); nest calls the same levels log and warn
  it('accepts the bridge names for the nest levels', () => {
    expect(resolveNestLogLevels('info')).toEqual(resolveNestLogLevels('log'));
    expect(resolveNestLogLevels(' WARNING ')).toEqual(['warn', 'error', 'fatal']);
  });

  // callers pick their own policy for a typo (fail fast or fall back), so it must be distinguishable
  it('returns undefined for an unknown name', () => {
    expect(resolveNestLogLevels('trace')).toBeUndefined();
  });

  // the list is quoted to operators on a rejected LOG_LEVEL, so it must not name anything unusable
  it('lists only names it resolves', () => {
    expect(LOG_LEVEL_NAMES).toContain('info');
    expect(LOG_LEVEL_NAMES.filter((name) => !resolveNestLogLevels(name))).toEqual([]);
  });
});
