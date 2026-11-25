import { describe, expect, it } from 'vitest';
import { isBreakGlassAccount } from '../sso-required-gate';

describe('isBreakGlassAccount', () => {
  it('is true for the user that the provider names', () => {
    expect(isBreakGlassAccount({ breakGlassUserId: 'user-1' }, 'user-1')).toBe(true);
  });

  it('is false for another user', () => {
    expect(isBreakGlassAccount({ breakGlassUserId: 'user-1' }, 'user-2')).toBe(false);
  });

  it('is false for each user when the provider names nobody', () => {
    expect(isBreakGlassAccount({ breakGlassUserId: null }, 'user-1')).toBe(false);
  });
});
