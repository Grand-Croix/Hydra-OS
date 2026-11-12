import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SSO_DOMAIN_CHECK_MAX_REQUESTS,
  SSO_DOMAIN_CHECK_WINDOW_SECONDS,
  shouldSkipSsoDomainCheckThrottle,
} from '../sso-domain-check.throttle';

const KEYS = ['AUTH_BYPASS_ENABLED', 'LOCAL_SIMULATION_ENABLED', 'HH_ENV', 'NODE_ENV', 'AUTH_BYPASS_ALLOWED_ENVS'] as const;

describe('ssoDomainCheckThrottle', () => {
  beforeEach(() => {
    for (const key of KEYS) vi.stubEnv(key, undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('caps at 20 requests per 60-second window', () => {
    expect(SSO_DOMAIN_CHECK_MAX_REQUESTS).toBe(20);
    expect(SSO_DOMAIN_CHECK_WINDOW_SECONDS).toBe(60);
  });

  it('skips throttling when the local-simulation bypass policy is active', () => {
    vi.stubEnv('LOCAL_SIMULATION_ENABLED', 'true');
    vi.stubEnv('HH_ENV', 'dev');
    vi.stubEnv('NODE_ENV', 'development');
    expect(shouldSkipSsoDomainCheckThrottle()).toBe(true);
  });

  it('throttles when the bypass policy is off', () => {
    expect(shouldSkipSsoDomainCheckThrottle()).toBe(false);
  });

  it('throttles in production even if the bypass flag is set', () => {
    vi.stubEnv('LOCAL_SIMULATION_ENABLED', 'true');
    vi.stubEnv('HH_ENV', 'dev');
    vi.stubEnv('NODE_ENV', 'production');
    expect(shouldSkipSsoDomainCheckThrottle()).toBe(false);
  });
});
