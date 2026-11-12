import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSsoDiscoveryTrustedOrigins, deriveTrustedOrigins } from '../auth-client.module';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('deriveTrustedOrigins', () => {
  it('includes configured origins plus the dev localhost origins', () => {
    vi.stubEnv('BASE_URL', 'https://hub.example.com/app');
    vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', 'https://a.example.com, https://b.example.com');
    expect(deriveTrustedOrigins()).toEqual([
      'https://hub.example.com',
      'https://a.example.com',
      'https://b.example.com',
      'http://localhost:5173',
      'http://localhost:3000',
    ]);
  });
});

describe('deriveSsoDiscoveryTrustedOrigins', () => {
  it('excludes the dev localhost origins', () => {
    vi.stubEnv('BASE_URL', 'https://hub.example.com');
    vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', 'https://idp.example.com');
    expect(deriveSsoDiscoveryTrustedOrigins()).toEqual(['https://hub.example.com', 'https://idp.example.com']);
    expect(deriveSsoDiscoveryTrustedOrigins()).not.toContain('http://localhost:3000');
    expect(deriveSsoDiscoveryTrustedOrigins()).not.toContain('http://localhost:5173');
  });

  it('returns an empty list when nothing is configured', () => {
    vi.stubEnv('BASE_URL', '');
    vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', '');
    expect(deriveSsoDiscoveryTrustedOrigins()).toEqual([]);
  });
});
