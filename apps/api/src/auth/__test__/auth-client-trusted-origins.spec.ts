import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSsoDiscoveryTrustedOrigins, deriveTrustedOrigins } from '../auth-client.module';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('deriveTrustedOrigins', () => {
  it('trusts only the configured origins when one is configured', () => {
    vi.stubEnv('BASE_URL', 'https://hub.example.com/app');
    vi.stubEnv('WEB_BASE_URL', '');
    vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', 'https://a.example.com, https://b.example.com');
    expect(deriveTrustedOrigins()).toEqual([
      'https://hub.example.com',
      'https://a.example.com',
      'https://b.example.com',
    ]);
  });

  it('trusts the two localhost origins when no origin is configured', () => {
    vi.stubEnv('BASE_URL', '');
    vi.stubEnv('WEB_BASE_URL', '');
    vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', '');
    expect(deriveTrustedOrigins()).toEqual(['http://localhost:5173', 'http://localhost:3000']);
  });

  it('keeps a localhost origin that the list names', () => {
    vi.stubEnv('BASE_URL', 'https://hub.example.com');
    vi.stubEnv('WEB_BASE_URL', '');
    vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', 'http://localhost:5173');
    expect(deriveTrustedOrigins()).toEqual(['https://hub.example.com', 'http://localhost:5173']);
  });

  it.each(['BASE_URL', 'WEB_BASE_URL', 'BETTER_AUTH_TRUSTED_ORIGINS'])(
    'does not trust a localhost origin when only %s is set',
    (name) => {
      for (const other of ['BASE_URL', 'WEB_BASE_URL', 'BETTER_AUTH_TRUSTED_ORIGINS']) vi.stubEnv(other, '');
      vi.stubEnv(name, 'https://hub.example.com');
      expect(deriveTrustedOrigins()).toEqual(['https://hub.example.com']);
    },
  );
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
