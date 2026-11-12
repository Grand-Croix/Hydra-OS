import { describe, expect, it } from 'vitest';

import { GrantRequestSchema } from '../../schemas';

const ZONE = '33333333-3333-4333-8333-333333333333';

function requestWith(ttlHours: number) {
  return GrantRequestSchema.safeParse({ zoneId: ZONE, ttlHours });
}

describe('GrantRequestSchema', () => {
  // NetBird's POST /api/setup-keys requires expires_in >= 86400s (24h): docs.netbird.io/ipa/resources/setup-keys
  it.each([1, 2, 12, 23])('rejects a %i-hour request as below NetBird\'s 24-hour floor', (ttlHours) => {
    const result = requestWith(ttlHours);

    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.join('.') === 'ttlHours');
      expect(issue?.message).toMatch(/at least 24/i);
    }
  });

  it.each([24, 48, 168])('accepts a %i-hour request at or above the 24-hour floor', (ttlHours) => {
    const result = requestWith(ttlHours);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.ttlHours).toBe(ttlHours);
    }
  });

  it('still rejects a request above the 168-hour (7-day) ceiling', () => {
    const result = requestWith(169);

    expect(result.success).toBe(false);
  });
});
