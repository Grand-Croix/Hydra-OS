import { ThrottlerException } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { getErrorMessage } from 'src/common/error-utils';
import { LoggerService } from 'src/logger/logger.service';

/** Shared Redis fixed-window rate limit: INCR, start the expiry on the first hit, throw past `max`.
 *  Fails open (and warns) if Redis is unavailable — a throttle outage must never block the gated action. */
export async function consumeFixedWindowBudget(
  redis: Redis,
  logger: LoggerService,
  params: { key: string; max: number; windowSeconds: number; logTag: string },
): Promise<boolean> {
  const { key, max, windowSeconds, logTag } = params;
  let count: number;
  try {
    count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSeconds);
  } catch (error) {
    logger.warn(`${logTag} throttle unavailable, failing open: ${getErrorMessage(error)}`);
    return true;
  }
  if (count > max) throw new ThrottlerException();
  return true;
}
