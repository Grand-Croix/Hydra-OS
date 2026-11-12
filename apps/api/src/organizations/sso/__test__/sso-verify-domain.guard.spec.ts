import { ThrottlerException } from '@nestjs/throttler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SsoVerifyDomainThrottleGuard } from '../sso-verify-domain.guard';

const KEYS = [
  'AUTH_BYPASS_ENABLED',
  'LOCAL_SIMULATION_ENABLED',
  'HH_ENV',
  'NODE_ENV',
  'AUTH_BYPASS_ALLOWED_ENVS',
] as const;

function build(redis: { incr: ReturnType<typeof vi.fn>; expire: ReturnType<typeof vi.fn> }) {
  const logger = { warn: vi.fn(), log: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const context = { organizationId: 'org-1' };
  return { guard: new SsoVerifyDomainThrottleGuard(redis as never, context as never, logger as never), logger };
}

describe('SsoVerifyDomainThrottleGuard', () => {
  beforeEach(() => {
    for (const key of KEYS) vi.stubEnv(key, undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('counts per organization and starts the window on the first request', async () => {
    const redis = { incr: vi.fn().mockResolvedValue(1), expire: vi.fn().mockResolvedValue(1) };
    await expect(build(redis).guard.canActivate()).resolves.toBe(true);
    expect(redis.incr).toHaveBeenCalledWith('sso-verify-domain:org-1');
    expect(redis.expire).toHaveBeenCalledWith('sso-verify-domain:org-1', 60);
  });

  it('allows up to the budget and throttles beyond it', async () => {
    const atLimit = { incr: vi.fn().mockResolvedValue(6), expire: vi.fn() };
    await expect(build(atLimit).guard.canActivate()).resolves.toBe(true);
    const over = { incr: vi.fn().mockResolvedValue(7), expire: vi.fn() };
    await expect(build(over).guard.canActivate()).rejects.toBeInstanceOf(ThrottlerException);
  });

  it('fails open and warns when redis is unavailable', async () => {
    const redis = { incr: vi.fn().mockRejectedValue(new Error('down')), expire: vi.fn() };
    const { guard, logger } = build(redis);
    await expect(guard.canActivate()).resolves.toBe(true);
    expect(logger.warn).toHaveBeenCalled();
  });
});
