import { describe, expect, it } from 'vitest';
import { getSsoSecretPepper } from '../sso-secret-pepper';

describe('getSsoSecretPepper', () => {
  it('returns the configured secret', () => {
    expect(getSsoSecretPepper({ BETTER_AUTH_SECRET: 'pepper-value' } as NodeJS.ProcessEnv)).toBe('pepper-value');
  });

  it('throws when the env var is missing, mirroring ConfigService.getOrThrow', () => {
    expect(() => getSsoSecretPepper({} as NodeJS.ProcessEnv)).toThrow('BETTER_AUTH_SECRET');
  });
});
