import { describe, expect, it } from 'vitest';

import { API_KEY_PREFIX, API_KEY_RATE_LIMIT_MAX, API_KEY_RATE_LIMIT_WINDOW_MS } from '../api-key-options';

describe('api key options', () => {
  it('keeps the prefix and the per-key rate limit that issued keys already carry', () => {
    expect(API_KEY_PREFIX).toBe('brk_');
    expect(API_KEY_RATE_LIMIT_WINDOW_MS).toBe(60_000);
    expect(API_KEY_RATE_LIMIT_MAX).toBe(100);
  });
});
