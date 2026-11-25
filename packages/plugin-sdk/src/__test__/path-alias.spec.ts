// proves the package entry exports the path alias method list. check-pack compiles a manifest with alias entries.
import { describe, expect, it } from 'vitest';

import { PATH_ALIAS_METHODS } from '../index';

describe('path aliases', () => {
  it('lists the five methods that an alias can name', () => {
    expect(PATH_ALIAS_METHODS).toEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
  });
});
