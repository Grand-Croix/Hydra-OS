import { describe, expect, it } from 'vitest';

import { contractFragment } from '../../contract';

describe('nomad contract OpenAPI visibility', () => {
  it('keeps every route internal (peer operator-plugin convention)', () => {
    for (const [key, route] of Object.entries(contractFragment)) {
      expect(route.metadata?.visibility, key).toBe('internal');
    }
  });
});
