import { ThrottlerException } from '@nestjs/throttler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SsoDomainCheckThrottleGuard } from '../sso-domain-check.guard';

const KEYS = ['AUTH_BYPASS_ENABLED', 'LOCAL_SIMULATION_ENABLED', 'HH_ENV', 'NODE_ENV', 'AUTH_BYPASS_ALLOWED_ENVS'] as const;

const contextFor = (ip: string) => ({
  switchToHttp: () => ({ getRequest: () => ({ ip }) }),
});

function build(count: number) {
  const incr = vi.fn().mockResolvedValue(count);
  const expire = vi.fn().mockResolvedValue(1);
  const logger = { warn: vi.fn(), log: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const guard = new SsoDomainCheckThrottleGuard({ incr, expire } as never, logger as never);
  return { guard, incr, expire, logger };
}

function buildFailing(error: Error) {
  const incr = vi.fn().mockRejectedValue(error);
  const expire = vi.fn();
  const logger = { warn: vi.fn(), log: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const guard = new SsoDomainCheckThrottleGuard({ incr, expire } as never, logger as never);
  return { guard, incr, expire, logger };
}

describe('SsoDomainCheckThrottleGuard', () => {
  beforeEach(() => {
    for (const key of KEYS) vi.stubEnv(key, undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('increments a per-ip redis counter and sets the window on the first request', async () => {
    const { guard, incr, expire } = build(1);
    await expect(guard.canActivate(contextFor('1.2.3.4') as never)).resolves.toBe(true);
    expect(incr).toHaveBeenCalledWith('sso-domain-check:1.2.3.4');
    expect(expire).toHaveBeenCalledWith('sso-domain-check:1.2.3.4', 60);
  });

  it('does not reset the window on subsequent requests under the limit', async () => {
    const { guard, expire } = build(20);
    await expect(guard.canActivate(contextFor('1.2.3.4') as never)).resolves.toBe(true);
    expect(expire).not.toHaveBeenCalled();
  });

  it('throws once the per-ip counter exceeds the limit', async () => {
    const { guard } = build(21);
    await expect(guard.canActivate(contextFor('1.2.3.4') as never)).rejects.toBeInstanceOf(ThrottlerException);
  });

  it('fails open (allows the request) and logs when redis is unavailable', async () => {
    const { guard, logger } = buildFailing(new Error('ECONNREFUSED'));
    await expect(guard.canActivate(contextFor('1.2.3.4') as never)).resolves.toBe(true);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('failing open'));
  });

  it('skips the redis check entirely when the bypass policy is active', async () => {
    vi.stubEnv('LOCAL_SIMULATION_ENABLED', 'true');
    vi.stubEnv('HH_ENV', 'dev');
    vi.stubEnv('NODE_ENV', 'development');
    const { guard, incr } = build(999);
    await expect(guard.canActivate(contextFor('1.2.3.4') as never)).resolves.toBe(true);
    expect(incr).not.toHaveBeenCalled();
  });
});
