import { describe, expect, it } from 'vitest';

import { teeConfigStepResultSchema } from '../step-results.js';

describe('teeConfigStepResultSchema', () => {
  it.each([
    { action: 'enabled', success: true },
    { skipped: true, reason: 'current=true, requested=true', success: true },
    { action: 'disabled' },
  ])('parses %j', (result) => {
    expect(teeConfigStepResultSchema.parse(result)).toEqual(result);
  });

  it('drops host_reset_at, which the hub does not read yet', () => {
    expect(teeConfigStepResultSchema.parse({ action: 'disabled', host_reset_at: 1_760_000_000 })).toEqual({
      action: 'disabled',
    });
  });

  it('rejects an action outside enabled and disabled', () => {
    expect(teeConfigStepResultSchema.safeParse({ action: 'reapplied' }).success).toBe(false);
  });
});
